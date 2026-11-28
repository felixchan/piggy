import { createHash } from "node:crypto";
import {
  type Agent,
  actions,
  agents,
  type Connection,
  changes,
  connect,
  projects,
  proposals,
  schema,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { callDoorTool } from "./door/call.ts";
import type { Services } from "./services.ts";
import { testServices } from "./testing.ts";

let connection: Connection;
let services: Services;
let app: ReturnType<typeof createApp>;
let tidewiseId: string;

const request = async <T>(method: string, path: string, body?: unknown, key?: string) => {
  const response = await app.request(path, {
    method,
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as T };
};

type Made = { agent: { name: string; keyPrefix: string }; key: string };

const makeAgent = (name: string, values: Record<string, unknown> = {}) =>
  request<Made>("POST", "/api/agents", {
    name,
    title: name,
    scopes: ["read", "propose", "tasks"],
    ...values,
  });

const agentNamed = async (name: string): Promise<Agent> => {
  const agent = await agents.byName(connection.db, name);
  if (!agent) throw new Error(`no agent ${name}`);
  return agent;
};

/** Plain SQL on the test database, for what no query of Piggy's does; its values are the test's own. */
const raw = (text: string) => connection.db.execute(text);

/** A tools/list over plain HTTP, as any client would send it. */
const listTools = (key: string) =>
  request("POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, key);

beforeAll(async () => {
  connection = connect(await freshDatabase("api_door"));
  services = testServices(connection.db);
  app = createApp(services);
  tidewiseId = (
    await projects.create(connection.db, {
      slug: "tidewise",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us"], competitors: [], terms: [] },
    })
  ).id;
});
afterAll(() => connection?.close());

describe("an agent's key", () => {
  it("is shown once, and stored only as its hash", async () => {
    const made = await makeAgent("keeper");
    expect(made.status).toBe(201);
    const { key } = made.body;
    expect(made.body.agent.keyPrefix).toBe(key.slice(0, 8));
    expect(made.body.agent).not.toHaveProperty("keyHash");
    const row = await agentNamed("keeper");
    expect(row.keyHash).toBe(createHash("sha256").update(key).digest("hex"));
    // Nowhere in the database: not in the agent's row, not in the log.
    const dump = await raw(
      "select (select json_agg(a) from agent a)::text || (select json_agg(l) from action l)::text as everything",
    );
    expect(String(dump.rows[0]?.everything)).not.toContain(key.slice(4));
    // Never again from the api.
    const listed = await request<unknown>("GET", "/api/agents");
    expect(JSON.stringify(listed.body)).not.toContain(key.slice(4));
    expect(JSON.stringify(listed.body)).not.toContain(row.keyHash);
  });

  it("is refused once replaced or revoked", async () => {
    const { key: first } = (await makeAgent("rekeyed")).body;
    expect((await listTools(first)).status).toBe(200);
    const replaced = await request<Made>("POST", "/api/agents/rekeyed/key");
    const second = replaced.body.key;
    expect(second).not.toBe(first);
    expect((await listTools(first)).status).toBe(401);
    expect((await listTools(second)).status).toBe(200);
    expect((await request("POST", "/api/agents/rekeyed/revoke")).status).toBe(200);
    expect((await listTools(second)).status).toBe(401);
    expect((await request("POST", "/api/agents/rekeyed/key")).status).toBe(404);
    const log = await actions.ofAgent(connection.db, (await agentNamed("rekeyed")).id);
    expect(log).toEqual([]);
  });

  it("marks the agent seen on each call", async () => {
    const { key } = (await makeAgent("seen")).body;
    expect((await agentNamed("seen")).lastSeenAt).toBeNull();
    await listTools(key);
    expect((await agentNamed("seen")).lastSeenAt).not.toBeNull();
  });
});

describe("a cap", () => {
  const propose = (agent: Agent, idempotencyKey: string) =>
    callDoorTool(services, agent, "changes.propose", {
      project: "tidewise",
      day: "2026-10-30",
      kind: "post",
      title: `post ${idempotencyKey}`,
      idempotencyKey,
    });

  it("counts only today's successful calls, from midnight UTC", async () => {
    await makeAgent("capped", { caps: { "proposals.make": 2 } });
    const agent = await agentNamed("capped");
    // Yesterday's calls, up to a millisecond before midnight UTC, and a refusal today.
    const midnight = new Date();
    midnight.setUTCHours(0, 0, 0, 0);
    for (const at of [new Date(midnight.getTime() - 1), new Date(midnight.getTime() - 3_600_000)]) {
      const row = await actions.record(connection.db, {
        actor: "agent",
        agentId: agent.id,
        tool: "changes.propose",
        projectId: tidewiseId,
        input: {},
        outcome: "ok",
      });
      await raw(`update action set at = '${at.toISOString()}' where id = '${row.id}'`);
    }
    const unknown = await callDoorTool(services, agent, "changes.propose", {
      project: "nowhere",
      day: "2026-10-30",
      kind: "post",
      title: "x",
      idempotencyKey: "refused-1",
    });
    expect(unknown).toEqual({ ok: false, reason: 'no project "nowhere" this agent may see' });

    expect((await propose(agent, "a")).ok).toBe(true);
    expect((await propose(agent, "b")).ok).toBe(true);
    const over = await propose(agent, "c");
    const tomorrow = new Date(midnight.getTime() + 86_400_000).toISOString();
    expect(over).toEqual({
      ok: false,
      reason: `cap proposals.make reached: 2 a day; it resets at ${tomorrow}`,
    });
    // A retry of a call that was let through is answered, not counted.
    expect((await propose(agent, "a")).ok).toBe(true);

    const today = await request<{
      agent: { today: { key: string; used: number; limit: number }[] };
    }>("GET", "/api/agents/capped");
    expect(today.body.agent.today.find((cap) => cap.key === "proposals.make")).toMatchObject({
      used: 2,
      limit: 2,
    });
  });
});

describe("idempotency", () => {
  it("answers a repeated write from the log, and refuses the key with another input", async () => {
    await makeAgent("retrier");
    const agent = await agentNamed("retrier");
    const input = { project: "tidewise", day: "2026-10-29", kind: "post", title: "Once" };
    const first = await callDoorTool(services, agent, "changes.propose", {
      ...input,
      idempotencyKey: "same",
    });
    const second = await callDoorTool(services, agent, "changes.propose", {
      ...input,
      idempotencyKey: "same",
    });
    expect(second).toEqual(first);
    const other = await callDoorTool(services, agent, "changes.propose", {
      ...input,
      title: "Twice",
      idempotencyKey: "same",
    });
    expect(other).toEqual({ ok: false, reason: "idempotency key reused with another input" });
    expect(await proposals.list(connection.db, { proposedBy: agent.id })).toHaveLength(1);
    const log = await actions.ofAgent(connection.db, agent.id);
    expect(log.map((row) => [row.tool, row.outcome, row.idempotencyKey])).toEqual([
      ["changes.propose", "refused", null],
      ["changes.propose", "ok", "same"],
    ]);
  });

  it("counts reads, one row per door tool and day", async () => {
    const agent = await agentNamed("retrier");
    for (let i = 0; i < 3; i++) await callDoorTool(services, agent, "projects.list", {});
    const reads = (await actions.ofAgent(connection.db, agent.id)).filter(
      (row) => row.tool === "projects.list",
    );
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({ outcome: "ok", count: 3, input: null });
  });

  it("refuses a write without its key, with zod's message", async () => {
    const agent = await agentNamed("retrier");
    const refused = await callDoorTool(services, agent, "changes.propose", {
      project: "tidewise",
      day: "2026-10-29",
      kind: "post",
      title: "No key",
    });
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.reason).toMatch(/^invalid input: idempotencyKey: /);
  });
});

describe("approving a proposal", () => {
  type Decided = { proposal: { status: string; ref: string | null; error: string | null } };

  it("records the change and the proposal's ref together", async () => {
    await makeAgent("proposer");
    const agent = await agentNamed("proposer");
    const made = await callDoorTool(services, agent, "changes.propose", {
      project: "tidewise",
      day: "2026-10-28",
      kind: "campaign",
      title: "Sydney posters",
      idempotencyKey: "posters",
    });
    if (!made.ok) throw new Error(made.reason);
    const id = (made.output.proposal as { id: string }).id;
    const approved = await request<Decided>("POST", `/api/proposals/${id}/approve`, {});
    expect(approved.body.proposal.status).toBe("approved");
    const [change] = (await changes.list(connection.db, tidewiseId)).filter((c) => c.ref === id);
    expect(change?.id).toBe(approved.body.proposal.ref);
    expect(change).toMatchObject({ day: "2026-10-28", kind: "campaign", title: "Sydney posters" });
    const again = await request<{ reason: string }>("POST", `/api/proposals/${id}/approve`, {});
    expect(again).toEqual({
      status: 409,
      body: { error: "refused", reason: "It was approved already." },
    });
  });

  it("leaves a proposal whose apply throws failed, and writes nothing else", async () => {
    const agent = await agentNamed("proposer");
    // A change proposal with no project: its apply refuses.
    const orphan = await proposals.create(connection.db, {
      projectId: null,
      kind: "change",
      payload: { day: "2026-10-28", kind: "post", title: "Nowhere", note: "" },
      summary: "Nowhere",
      proposedBy: agent.id,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const before = await connection.db.select().from(schema.change);
    const failed = await request<Decided>("POST", `/api/proposals/${orphan.id}/approve`, {
      note: "try",
    });
    expect(failed.body.proposal).toMatchObject({
      status: "failed",
      ref: null,
      error: "Error: a change belongs to a project",
    });
    expect(await connection.db.select().from(schema.change)).toEqual(before);
    const [logged] = (
      await raw(`select actor, tool, outcome, reason from action where ref = '${orphan.id}'`)
    ).rows;
    expect(logged).toMatchObject({
      actor: "owner",
      tool: "proposals.approve",
      outcome: "failed",
      reason: "Error: a change belongs to a project",
    });
  });

  it("can't approve an expired one", async () => {
    const agent = await agentNamed("proposer");
    const lapsed = await proposals.create(connection.db, {
      projectId: tidewiseId,
      kind: "change",
      payload: { day: "2026-10-01", kind: "post", title: "Late", note: "" },
      summary: "Late",
      proposedBy: agent.id,
      expiresAt: new Date(Date.now() - 1000),
    });
    const refused = await request("POST", `/api/proposals/${lapsed.id}/approve`, {});
    expect(refused).toEqual({
      status: 409,
      body: { error: "refused", reason: "It expired before it was decided." },
    });
    expect((await changes.list(connection.db, tidewiseId)).some((c) => c.ref === lapsed.id)).toBe(
      false,
    );
  });
});

describe("a task", () => {
  type Listed = {
    tasks: {
      id: string;
      status: string;
      result: string | null;
      claimant: { name: string } | null;
    }[];
  };

  it("is written by the owner, taken and finished by an agent through the door", async () => {
    await makeAgent("worker", { scopes: ["tasks"] });
    const agent = await agentNamed("worker");
    const written = await request<{ task: { id: string } }>("POST", "/api/tasks", {
      project: "tidewise",
      title: "Find twenty sunscreen creators in Australia",
      assignee: "worker",
    });
    expect(written.status).toBe(201);
    const taken = await callDoorTool(services, agent, "tasks.next", { idempotencyKey: "n-1" });
    expect(taken.ok && (taken.output.task as { id: string }).id).toBe(written.body.task.id);
    const none = await callDoorTool(services, agent, "tasks.next", { idempotencyKey: "n-2" });
    expect(none).toEqual({ ok: true, output: { task: null } });
    const done = await callDoorTool(services, agent, "tasks.done", {
      id: written.body.task.id,
      result: "twenty, in the sheet",
      idempotencyKey: "d-1",
    });
    expect(done.ok).toBe(true);
    const listed = await request<Listed>("GET", "/api/tasks");
    expect(listed.body.tasks[0]).toMatchObject({
      status: "done",
      result: "twenty, in the sheet",
      claimant: { name: "worker" },
    });
    // Done, it can't be dropped.
    expect((await request("POST", `/api/tasks/${written.body.task.id}/drop`)).status).toBe(409);
  });

  it("refuses an assignee or project that doesn't exist", async () => {
    const refused = await request("POST", "/api/tasks", {
      project: "nowhere",
      title: "x",
      assignee: "nobody",
    });
    expect(refused).toEqual({
      status: 400,
      body: {
        error: "invalid",
        issues: [
          { field: "project", message: "no such project" },
          { field: "assignee", message: "no such agent" },
        ],
      },
    });
  });
});
