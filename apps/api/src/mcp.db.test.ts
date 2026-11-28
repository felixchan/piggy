import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { type Connection, connect, connections, creators, outreach, runs, tasks } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { fetches } from "@piggy/fetch";
import { getTool } from "@piggy/registry";
import { appStoreSearch } from "@piggy/tool-appstore-search";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import type { Services } from "./services.ts";
import { testServices } from "./testing.ts";

let connection: Connection;
let app: ReturnType<typeof createApp>;
let key: string;
const clients: Client[] = [];

/**
 * The queue a test run goes through: each run done at once by its tool, on
 * its recordings, as the worker does with `PIGGY_FETCH=fixtures`.
 */
const runningQueue = (db: Connection["db"], recorded: typeof fetch): Services["queue"] => ({
  sendRuns: async (ids) => {
    for (const id of ids) {
      const run = await runs.start(db, id);
      const tool = run && getTool(run.toolId);
      if (!run || !tool) throw new Error(`no run ${id}`);
      const ctx = { fetch: recorded, signal: new AbortController().signal, log: () => {} };
      await runs.succeed(
        db,
        id,
        tool.output.parse(await tool.run(tool.input.parse(run.input), ctx)),
      );
    }
  },
  syncWatch: async () => {},
  removeWatch: async () => {},
  sendImport: async () => {},
  syncImport: async () => {},
  sendCodes: async () => {},
  sendCodesSweep: async () => {},
  sendSettle: async () => {},
  sendPayeesSync: async () => {},
  sendPayouts: async () => {},
  wake: async () => {},
});

const owner = async <T>(method: string, path: string, body?: unknown) => {
  const response = await app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as T };
};

/** The SDK's own client, speaking to the app in process with an agent's key. */
const connectAs = async (bearer: string) => {
  const client = new Client({ name: "piggy-test", version: "0.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://piggy.test/mcp"), {
    fetch: async (url, init) => app.fetch(new Request(url, init)),
    requestInit: { headers: { Authorization: `Bearer ${bearer}` } },
  });
  await client.connect(transport);
  clients.push(client);
  return { client, transport };
};

type Structured = Record<string, unknown> & {
  project?: { slug: string };
  run?: { id: string; status: string; output?: { apps: unknown[] } };
  proposal?: { id: string; status: string; ref: string | null; summary: string };
  changes?: { id: string; ref: string | null; title: string }[];
};

const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { type: string; text: string }[])[0]?.text ?? "";
  return { isError: result.isError === true, text, out: result.structuredContent as Structured };
};

beforeAll(async () => {
  connection = connect(await freshDatabase("api_mcp"));
  const recorded = await fetches.fixtures([appStoreSearch]);
  app = createApp(testServices(connection.db, { queue: runningQueue(connection.db, recorded) }));
  await owner("POST", "/api/projects", {
    slug: "tidewise",
    name: "Tidewise",
    hue: "amber",
    context: { countries: ["us"], terms: ["uv index"] },
  });
  await owner("POST", "/api/projects", { slug: "hidden", name: "Hidden", hue: "sky", context: {} });
  const made = await owner<{ key: string; address: string }>("POST", "/api/agents", {
    name: "assistant",
    title: "Assistant",
    scopes: ["read", "research", "propose"],
    caps: { "proposals.make": 1 },
    projects: ["tidewise"],
  });
  expect(made.status).toBe(201);
  expect(made.body.address).toBe("http://127.0.0.1:4310/mcp");
  key = made.body.key;
});
afterAll(async () => {
  for (const client of clients) await client.close();
  await connection?.close();
});

describe("the door, through the MCP SDK's own client", () => {
  it("speaks the SDK's current revision, and lists only the door tools its scopes open", async () => {
    const { client, transport } = await connectAs(key);
    expect(transport.protocolVersion).toBe("2025-11-25");
    expect(client.getServerVersion()?.name).toBe("piggy");
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      "door.whoami",
      "projects.list",
      "project.get",
      "numbers.read",
      "changes.list",
      "tools.list",
      "runs.get",
      "runs.list",
      "runs.start",
      "changes.propose",
      "proposals.get",
      "proposals.list",
      "program.get",
      "creators.list",
      "creators.get",
      "deals.propose",
      "deals.status",
      "playbook.read",
      "outreach.thread",
    ]);
    const propose = tools.find((tool) => tool.name === "changes.propose");
    expect(propose?.inputSchema.required).toContain("idempotencyKey");
    expect(propose?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
  });

  it("reads its project, and never one outside its list", async () => {
    const { client } = await connectAs(key);
    const listed = await call(client, "projects.list");
    expect((listed.out.projects as { slug: string }[]).map((p) => p.slug)).toEqual(["tidewise"]);
    expect((await call(client, "project.get", { project: "tidewise" })).out.project?.slug).toBe(
      "tidewise",
    );
    const hidden = await call(client, "project.get", { project: "hidden" });
    expect(hidden).toMatchObject({ isError: true, text: 'no project "hidden" this agent may see' });
    const missing = await call(client, "project.get", { project: "nowhere" });
    expect(missing.text).toBe('no project "nowhere" this agent may see');
  });

  it("starts a run of the App Store search, on its recording, and reads what it found", async () => {
    const { client } = await connectAs(key);
    const started = await call(client, "runs.start", {
      tool: "appstore-search",
      input: { term: "uv index", country: "us" },
      project: "tidewise",
      idempotencyKey: "search-1",
    });
    expect(started.isError).toBe(false);
    const id = started.out.run?.id as string;
    const read = await call(client, "runs.get", { id });
    expect(read.out.run?.status).toBe("succeeded");
    expect(read.out.run?.output?.apps.length).toBeGreaterThan(0);
    // The same key again: the first answer, and no second run.
    const again = await call(client, "runs.start", {
      tool: "appstore-search",
      input: { term: "uv index", country: "us" },
      project: "tidewise",
      idempotencyKey: "search-1",
    });
    expect(again.out.run?.id).toBe(id);
    const listed = await call(client, "runs.list", { project: "tidewise" });
    expect((listed.out.runs as unknown[]).length).toBe(1);
    const bad = await call(client, "runs.start", {
      tool: "appstore-search",
      input: { term: "uv index", country: "xx" },
      idempotencyKey: "search-2",
    });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/^invalid input: input\.country: /);
  });

  it("proposes a change, is refused over its cap and without its scope, and sees its proposal approved", async () => {
    const { client } = await connectAs(key);
    const proposed = await call(client, "changes.propose", {
      project: "tidewise",
      day: "2026-10-30",
      kind: "post",
      title: "Maya's first video",
      idempotencyKey: "post-1",
    });
    expect(proposed.out.proposal).toMatchObject({
      status: "waiting",
      summary: "2026-10-30 · post: Maya's first video",
    });
    const id = proposed.out.proposal?.id as string;

    const over = await call(client, "changes.propose", {
      project: "tidewise",
      day: "2026-10-30",
      kind: "post",
      title: "A second video",
      idempotencyKey: "post-2",
    });
    expect(over.isError).toBe(true);
    expect(over.text).toMatch(
      /^cap proposals\.make reached: 1 a day; it resets at \d{4}-\d{2}-\d{2}T00:00:00\.000Z$/,
    );

    const unscoped = await call(client, "tasks.next", { idempotencyKey: "t-1" });
    expect(unscoped).toMatchObject({ isError: true, text: 'this key lacks the scope "tasks"' });

    const approved = await owner<{ proposal: { status: string; ref: string } }>(
      "POST",
      `/api/proposals/${id}/approve`,
      { note: "yes" },
    );
    expect(approved.status).toBe(200);
    expect(approved.body.proposal.status).toBe("approved");

    const seen = await call(client, "proposals.get", { id });
    expect(seen.out.proposal).toMatchObject({
      status: "approved",
      ref: approved.body.proposal.ref,
    });
    const changes = await call(client, "changes.list", { project: "tidewise" });
    expect(changes.out.changes?.map((c) => [c.id, c.ref, c.title])).toEqual([
      [approved.body.proposal.ref, id, "Maya's first video"],
    ]);
  });

  it("finds a creator, measures them, is refused a deal off the menu, and sees one on it approved; records a post and checks it", async () => {
    const made = await owner<{ key: string }>("POST", "/api/agents", {
      name: "scout",
      title: "Scout",
      scopes: ["read", "creators", "propose"],
      projects: ["tidewise"],
    });
    const { client } = await connectAs(made.body.key);
    const added = await call(client, "creators.add", {
      project: "tidewise",
      name: "Maya",
      country: "au",
      email: "maya@example.com",
      emailSourceUrl: "https://linktr.ee/maya.sun",
      channels: [{ platform: "tiktok", handle: "maya.sun", url: "https://tiktok.com/@maya.sun" }],
      idempotencyKey: "add-maya",
    });
    expect(added.isError).toBe(false);
    const creatorId = (added.out.creator as { id: string }).id;
    const read = await call(client, "creators.get", { project: "tidewise", id: creatorId });
    const channel = (read.out.channels as { id: string }[])[0];
    const measured = await call(client, "channels.measure", {
      project: "tidewise",
      channelId: channel?.id,
      followers: 41_200,
      engagement: 0.058,
      audienceCountries: ["au", "nz"],
      idempotencyKey: "measure-1",
    });
    expect(measured.out.measurement).toMatchObject({ followers: 41_200, engagement: 0.058 });
    for (const stage of ["contacted", "replied", "agreed"]) {
      await call(client, "creators.move", {
        project: "tidewise",
        id: creatorId,
        stage,
        idempotencyKey: `move-${stage}`,
      });
    }

    const program = await call(client, "program.get", { project: "tidewise" });
    expect(program.out.program).toMatchObject({
      menu: { shareBps: 5000, windowMonths: 12, freePeriod: "ONE_MONTH" },
      offer: { status: "waiting", waits: "the creator program is off" },
    });
    const off = await call(client, "deals.propose", {
      project: "tidewise",
      creatorId,
      feeCents: 30000,
      idempotencyKey: "deal-off",
    });
    expect(off).toMatchObject({
      isError: true,
      text: "not on the program's menu: fee 30000 cents; the menu: share 5000 bps, window 12 months, free period ONE_MONTH, fee none or one of 5000, 10000, 20000 cents",
    });
    const on = await call(client, "deals.propose", {
      project: "tidewise",
      creatorId,
      feeCents: 5000,
      idempotencyKey: "deal-on",
    });
    expect(on.out.proposal).toMatchObject({
      status: "waiting",
      summary: "Maya: 50% for 12 months, free 1 month, fee $50.00",
    });
    const approved = await owner<{ proposal: { status: string } }>(
      "POST",
      `/api/proposals/${on.out.proposal?.id}/approve`,
      {},
    );
    expect(approved.body.proposal.status).toBe("approved");
    const after = await call(client, "creators.get", { project: "tidewise", id: creatorId });
    // Her word is hers to choose on the portal; her code waits for her signature.
    expect(after.out.creator).toMatchObject({ stage: "active", word: null });
    expect(after.out.code).toMatchObject({
      status: "waiting",
      word: null,
      waits: "the deal isn't signed yet",
    });
    expect(after.out.counts).toEqual({
      redemptions: 0,
      trials: 0,
      paying: 0,
      earnedCents: 0,
      currency: "USD",
    });

    // deals.status: the agent's own deals, each with its code's status, and nothing about money.
    const status = await call(client, "deals.status", { project: "tidewise" });
    expect(status.isError).toBe(false);
    const deals = status.out.deals as Record<string, unknown>[];
    expect(deals).toHaveLength(1);
    expect(deals[0]).toMatchObject({
      creatorId,
      creatorName: "Maya",
      word: null,
      status: "approved",
      endedAt: null,
      codeStatus: "waiting",
    });
    expect(Object.keys(deals[0] ?? {}).sort()).toEqual([
      "approvedAt",
      "codeStatus",
      "creatorId",
      "creatorName",
      "endedAt",
      "id",
      "status",
      "word",
    ]);

    const posted = await call(client, "posts.add", {
      project: "tidewise",
      creatorId,
      url: "https://tiktok.com/@maya.sun/video/1",
      platform: "tiktok",
      postedOn: "2026-10-30",
      idempotencyKey: "post-maya",
    });
    const postId = (posted.out.post as { id: string }).id;
    const checked = await call(client, "posts.check", {
      project: "tidewise",
      postId,
      disclosed: true,
      claimsOk: true,
      idempotencyKey: "check-maya",
    });
    expect(checked.out).toMatchObject({ check: { disclosed: true }, hold: null });

    // numbers.read and changes.list answer through their whole schemas; the post is a change.
    const numbers = await call(client, "numbers.read", {
      project: "tidewise",
      from: "2026-10-01",
      until: "2026-10-30",
    });
    expect(numbers.isError).toBe(false);
    expect((numbers.out.numbers as { funnel: unknown[] }).funnel).toHaveLength(5);
    const changes = await call(client, "changes.list", { project: "tidewise" });
    expect(changes.out.changes?.find((c) => c.ref === postId)?.title).toBe("Maya's post");
  });

  it("reads the playbook both ways, sends a pitch queued for the window, is refused one with no published address, and takes a reply as an answer task and sorts it", async () => {
    const made = await owner<{ key: string }>("POST", "/api/agents", {
      name: "writer",
      title: "Writer",
      scopes: ["read", "creators", "outreach", "tasks"],
      projects: ["tidewise"],
    });
    const { client } = await connectAs(made.body.key);

    // The playbook as resources, for a client that reads them, and as a door tool for one that doesn't.
    const { resources } = await client.listResources();
    expect(resources.map((resource) => resource.uri)).toEqual([
      "playbook://tidewise/README.md",
      "playbook://tidewise/never.md",
      "playbook://tidewise/the-disclosure.md",
      "playbook://tidewise/the-pitch.md",
      "playbook://tidewise/who-tidewise-is.md",
      "playbook://tidewise/who-to-write-to.md",
    ]);
    const readme = await client.readResource({ uri: "playbook://tidewise/README.md" });
    expect(readme.contents[0]).toMatchObject({ mimeType: "text/markdown" });
    expect(readme.contents[0]).toMatchObject({
      text: expect.stringContaining("Agents read it before writing to a creator."),
    });
    await expect(
      client.readResource({ uri: "playbook://tidewise/../../AGENTS.md" }),
    ).rejects.toThrow(/no resource/);
    const listed = await call(client, "playbook.read", { project: "tidewise" });
    expect((listed.out.files as { file: string; title: string }[])[3]).toEqual({
      file: "the-pitch.md",
      uri: "playbook://tidewise/the-pitch.md",
      title: "The pitch",
    });
    const thePitch = await call(client, "playbook.read", {
      project: "tidewise",
      file: "the-pitch.md",
    });
    expect(String(thePitch.out.text)).toContain("One short email, plain words, no flattery.");

    // The owner connects the mailbox; its check is Google's, so here it is recorded ok.
    const saved = await owner<{ connection: { status: string } }>(
      "PUT",
      "/api/projects/tidewise/connections/gmail",
      {
        settings: {
          address: "outreach@tidewise-mail.test",
          displayName: "Tidewise (AI assistant)",
          signature: "Tidewise's assistant (AI), writing for Tidewise's founder",
          payer: "Example Co.",
          postalAddress: "PO Box 100, Austin, TX 78701",
        },
        secret: { clientId: "c.apps.googleusercontent.com", clientSecret: "s", refreshToken: "r" },
      },
    );
    expect(saved.status).toBe(200);
    const tidewise = (await call(client, "project.get", { project: "tidewise" })).out
      .project as unknown as {
      id: string;
    };
    const mailbox = await connections.record(connection.db, tidewise.id, "gmail", {
      status: "ok",
      error: null,
    });

    const add = async (name: string, email: string | null) =>
      (
        await call(client, "creators.add", {
          project: "tidewise",
          name,
          country: "us",
          email,
          emailSourceUrl: email && `https://linktr.ee/${name.toLowerCase()}`,
          channels: [{ platform: "tiktok", handle: name, url: `https://tiktok.com/@${name}` }],
          idempotencyKey: `add-${name}`,
        })
      ).out.creator as { id: string };
    const lena = await add("Lena", "lena@example.com");
    const sent = await call(client, "outreach.send", {
      project: "tidewise",
      creatorId: lena.id,
      kind: "pitch",
      subject: "Your sun-safety video",
      body: "Hi Lena,\n\nYour video on sun safety at the beach was clear.",
      idempotencyKey: "pitch-lena",
    });
    // The program's first pitches wait on the owner: this one is a proposal, not yet queued.
    expect(sent.isError, sent.text).toBe(false);
    expect(sent.out).toMatchObject({
      queued: null,
      proposal: {
        kind: "pitch",
        status: "waiting",
        summary: "Pitch to Lena: Your sun-safety video",
      },
    });

    const quiet = await add("Quinn", null);
    const refused = await call(client, "outreach.send", {
      project: "tidewise",
      creatorId: quiet.id,
      kind: "pitch",
      subject: "Hi",
      body: "Hi Quinn,",
      idempotencyKey: "pitch-quinn",
    });
    expect(refused).toMatchObject({
      isError: true,
      text: "Quinn has no published address: give their business email and the page it was published on (creators.update)",
    });

    // The owner approves it: queued for Lena's window, as the rules allow.
    const approved = await owner<{ proposal: { status: string; ref: string } }>(
      "POST",
      `/api/proposals/${(sent.out.proposal as { id: string }).id}/approve`,
      {},
    );
    expect(approved.body.proposal.status).toBe("approved");
    const thread = (await outreach.latestThread(connection.db, lena.id)) as { id: string };
    const [message] = await outreach.messagesOf(connection.db, thread.id);
    if (!message) throw new Error("no message queued");
    expect(message).toMatchObject({ id: approved.body.proposal.ref, status: "queued" });

    // It goes, and Lena writes back: the worker's reading makes it an answer task.
    await outreach.markSent(connection.db, message.id, {
      gmailMessageId: "g1",
      gmailThreadId: "t1",
      at: new Date(),
    });
    await creators.move(connection.db, lena.id, "candidate", "contacted");
    expect(
      await outreach.settleIncoming(
        connection.db,
        { id: mailbox?.id ?? "", projectId: tidewise.id },
        {
          id: "r1",
          threadId: "t1",
          receivedAt: new Date(),
          from: "Lena <lena@example.com>",
          subject: "Re: Your sun-safety video",
          messageId: "<r1@mail.example.com>",
          references: [],
          text: "Yes, I'd like to try it. How does the share work?",
          reportType: null,
        },
      ),
    ).toBe("answer");

    // The invitation tasks of the deals approved above are older: the owner drops them here.
    for (const old of await tasks.list(connection.db, { status: "open" })) {
      if (old.kind === "invite") await tasks.drop(connection.db, old.id);
    }
    const next = await call(client, "tasks.next", { idempotencyKey: "task-1" });
    const task = next.out.task as { kind: string; payload: { thread: string; message: string } };
    expect(task).toMatchObject({ kind: "answer", payload: { thread: thread.id } });
    const read = await call(client, "outreach.thread", {
      project: "tidewise",
      id: task.payload.thread,
    });
    // The thread shows Piggy's message whole, but never its unsubscribe link.
    const shown = read.out.messages as { direction: string; body: string }[];
    expect(shown[0]?.body).toContain("Reply STOP, or unsubscribe: [unsubscribe link]");
    expect(JSON.stringify(shown)).not.toMatch(/\/u\/[\w-]{20,}/);
    expect((read.out.messages as { direction: string }[]).map((m) => m.direction)).toEqual([
      "out",
      "in",
    ]);
    const sorted = await call(client, "outreach.classify", {
      project: "tidewise",
      messageId: task.payload.message,
      class: "interested",
      agreed: true,
      idempotencyKey: "classify-1",
    });
    expect(sorted.out).toMatchObject({
      message: { class: "interested" },
      creator: { id: lena.id, stage: "agreed" },
    });
  });

  it("refuses a request without a live key before it reaches the server", async () => {
    await expect(connectAs("pig_not-a-key-anyone-was-given-000000000000000")).rejects.toThrow();
    const response = await app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "unauthorized",
      reason: "the key is unknown or revoked",
    });
  });
});
