import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as actions from "./actions.ts";
import * as agents from "./agents.ts";
import * as changes from "./changes.ts";
import { type Connection, connect } from "./client.ts";
import * as projects from "./projects.ts";
import * as proposals from "./proposals.ts";
import { proposal, task } from "./schema/index.ts";
import * as tasks from "./tasks.ts";
import { freshDatabase } from "./testing.ts";

let connection: Connection;
let tidewiseId: string;
let otherId: string;
let assistant: agents.Agent;
let grok: agents.Agent;

const agent = (name: string, projectSlugs: string[] = []) =>
  agents.create(connection.db, {
    name,
    title: name,
    scopes: ["read"],
    caps: {},
    projects: projectSlugs,
    keyHash: `hash-of-${name}`,
    keyPrefix: "pig_abcd",
  });

beforeAll(async () => {
  connection = connect(await freshDatabase("door"));
  const project = (slug: string) =>
    projects.create(connection.db, {
      slug,
      name: slug,
      hue: "amber",
      context: { countries: ["us"], competitors: [], terms: [] },
    });
  tidewiseId = (await project("tidewise")).id;
  otherId = (await project("other")).id;
  assistant = await agent("assistant");
  grok = await agent("grok", ["tidewise"]);
});
afterAll(() => connection?.close());

describe("an agent", () => {
  it("is found by its key's hash while live, and never once revoked", async () => {
    const { db } = connection;
    const scout = await agent("scout");
    expect((await agents.byKeyHash(db, "hash-of-scout"))?.id).toBe(scout.id);
    await agents.revoke(db, scout.id);
    expect(await agents.byKeyHash(db, "hash-of-scout")).toBeUndefined();
    expect(await agents.replaceKey(db, scout.id, { keyHash: "new", keyPrefix: "pig_new0" })).toBe(
      undefined,
    );
  });

  it("reaches every project with an empty list, and only its own otherwise", async () => {
    expect(await agents.reach(connection.db, assistant)).toBeUndefined();
    expect(await agents.reach(connection.db, grok)).toEqual([tidewiseId]);
    expect(await agents.reach(connection.db, { projects: ["no-such"] })).toEqual([]);
  });
});

describe("the action log", () => {
  it("counts an agent's reads in one row per door tool and day", async () => {
    const { db } = connection;
    for (let i = 0; i < 3; i++) {
      await actions.countRead(db, {
        agentId: assistant.id,
        tool: "projects.list",
        day: "2026-10-30",
      });
    }
    await actions.countRead(db, {
      agentId: assistant.id,
      tool: "projects.list",
      day: "2026-10-31",
    });
    const rows = (await actions.ofAgent(db, assistant.id)).filter(
      (r) => r.tool === "projects.list",
    );
    expect(rows.map((r) => [r.day, r.count, r.input]).sort()).toEqual([
      ["2026-10-30", 3, null],
      ["2026-10-31", 1, null],
    ]);
  });

  it("holds one write per agent and idempotency key", async () => {
    const { db } = connection;
    const write = {
      actor: "agent" as const,
      agentId: assistant.id,
      tool: "changes.propose",
      projectId: tidewiseId,
      input: { title: "x" },
      outcome: "ok" as const,
      idempotencyKey: "k-1",
    };
    await actions.record(db, write);
    await expect(actions.record(db, write)).rejects.toThrow();
    // Another agent may use the same key.
    await actions.record(db, { ...write, agentId: grok.id });
    expect((await actions.byIdempotencyKey(db, assistant.id, "k-1"))?.input).toEqual({
      title: "x",
    });
  });

  it("refuses an owner's row that names an agent, and an agent's that names none", async () => {
    const { db } = connection;
    const row = { tool: "agents.make", projectId: null, input: {}, outcome: "ok" as const };
    await expect(
      actions.record(db, { ...row, actor: "owner", agentId: assistant.id }),
    ).rejects.toThrow();
    await expect(actions.record(db, { ...row, actor: "agent", agentId: null })).rejects.toThrow();
  });
});

describe("a proposal", () => {
  const propose = (expiresAt = new Date(Date.now() + 86_400_000)) =>
    proposals.create(connection.db, {
      projectId: tidewiseId,
      kind: "change",
      payload: { day: "2026-10-30", kind: "post", title: "A post", note: "" },
      summary: "A post",
      proposedBy: assistant.id,
      expiresAt,
    });

  it("is approved once, what apply made its ref, in the same transaction", async () => {
    const { db } = connection;
    const waiting = await propose();
    const approved = await proposals.approve(db, waiting.id, "fine", async (tx, row) => {
      const made = await changes.record(tx, tidewiseId, {
        day: "2026-10-30",
        kind: "post",
        title: "A post",
        note: "",
        ref: row.id,
      });
      return { ref: made.id };
    });
    if (!("decided" in approved)) throw new Error("not approved");
    expect(approved.decided).toMatchObject({ status: "approved", note: "fine" });
    expect(approved.decided.appliedAt).not.toBeNull();
    const [made] = (await changes.list(db, tidewiseId)).filter((c) => c.ref === waiting.id);
    expect(made?.id).toBe(approved.decided.ref);
    expect(await proposals.approve(db, waiting.id, "", async () => ({ ref: "x" }))).toEqual({
      refused: "approved",
    });
  });

  it("writes nothing when apply throws, and the caller marks it failed", async () => {
    const { db } = connection;
    const waiting = await propose();
    const before = (await changes.list(db, tidewiseId)).length;
    await expect(
      proposals.approve(db, waiting.id, "", async (tx, row) => {
        await changes.record(tx, tidewiseId, {
          day: "2026-10-30",
          kind: "post",
          title: "Half done",
          note: "",
          ref: row.id,
        });
        throw new Error("the store refused");
      }),
    ).rejects.toThrow("the store refused");
    expect((await changes.list(db, tidewiseId)).length).toBe(before);
    expect((await proposals.get(db, waiting.id))?.status).toBe("waiting");
    const failed = await proposals.fail(db, waiting.id, "", "Error: the store refused");
    expect(failed).toMatchObject({ status: "failed", error: "Error: the store refused" });
  });

  it("lapses at its expiry: listed as expired, and never approved", async () => {
    const { db } = connection;
    const lapsed = await propose(new Date(Date.now() - 1000));
    let applied = false;
    expect(
      await proposals.approve(db, lapsed.id, "", async () => {
        applied = true;
        return { ref: "x" };
      }),
    ).toEqual({ refused: "expired" });
    expect(applied).toBe(false);
    const soon = await propose(new Date(Date.now() + 86_400_000));
    await db
      .update(proposal)
      .set({ expiresAt: sql`now() - interval '1 minute'` })
      .where(eq(proposal.id, soon.id));
    const listed = await proposals.list(db, { proposedBy: assistant.id });
    expect(listed.find((p) => p.id === soon.id)?.status).toBe("expired");
    expect(await proposals.decline(db, soon.id, "")).toEqual({ refused: "expired" });
  });
});

describe("a task", () => {
  /** Each task a second after the last, so oldest-first is plain. */
  let written = 0;
  const ask = async (values: Partial<tasks.NewTaskRow> = {}) => {
    const made = await tasks.create(connection.db, {
      projectId: null,
      kind: "ask",
      title: "Find twenty sunscreen creators in Australia",
      body: "",
      payload: {},
      assignee: null,
      dueAt: null,
      createdBy: "owner",
      ...values,
    });
    written += 1;
    await connection.db
      .update(task)
      .set({ createdAt: sql`now() - make_interval(secs => ${1000 - written})` })
      .where(eq(task.id, made.id));
    return made;
  };

  beforeEach(async () => {
    await connection.db.delete(task);
  });

  it("goes to one agent when two claim it at once", async () => {
    const { db } = connection;
    const only = await ask();
    const claims = await Promise.all([
      tasks.next(db, assistant.id, undefined),
      tasks.next(db, grok.id, [tidewiseId]),
    ]);
    const won = claims.filter((claim) => claim !== undefined);
    expect(won).toHaveLength(1);
    expect(won[0]?.id).toBe(only.id);
    expect(won[0]?.status).toBe("claimed");
  });

  it("is taken oldest first, only if assigned to the agent or any, within its projects", async () => {
    const { db } = connection;
    await ask({ title: "for assistant", assignee: assistant.id });
    await ask({ title: "in other", projectId: otherId });
    await ask({ title: "in tidewise", projectId: tidewiseId });
    expect((await tasks.next(db, grok.id, [tidewiseId]))?.title).toBe("in tidewise");
    expect(await tasks.next(db, grok.id, [tidewiseId])).toBeUndefined();
    expect((await tasks.next(db, assistant.id, undefined))?.title).toBe("for assistant");
    expect((await tasks.next(db, assistant.id, undefined))?.title).toBe("in other");
  });

  it("opens again when a claim is older than a day, for another agent to take", async () => {
    const { db } = connection;
    const stale = await ask();
    await tasks.next(db, assistant.id, undefined);
    expect(await tasks.next(db, grok.id, [tidewiseId])).toBeUndefined();
    await db
      .update(task)
      .set({ claimedAt: sql`now() - interval '25 hours'` })
      .where(eq(task.id, stale.id));
    expect((await tasks.list(db)).find((t) => t.id === stale.id)?.status).toBe("open");
    expect((await tasks.next(db, grok.id, [tidewiseId]))?.claimedBy).toBe(grok.id);
    // The lapsed claimant can no longer finish it.
    expect(await tasks.done(db, assistant.id, stale.id, "late")).toBeUndefined();
    expect((await tasks.done(db, grok.id, stale.id, "twenty found"))?.status).toBe("done");
  });

  it("is given back open with why, and dropped by the owner unless done", async () => {
    const { db } = connection;
    const given = await ask();
    await tasks.next(db, assistant.id, undefined);
    expect(await tasks.release(db, grok.id, given.id, "not mine")).toBeUndefined();
    expect(await tasks.release(db, assistant.id, given.id, "no creators there")).toMatchObject({
      status: "open",
      claimedBy: null,
      releasedReason: "no creators there",
    });
    expect((await tasks.drop(db, given.id))?.status).toBe("dropped");
    expect(await tasks.drop(db, given.id)).toBeUndefined();
  });
});
