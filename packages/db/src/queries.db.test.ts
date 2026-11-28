import { inputKey } from "@piggy/core";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Connection, connect } from "./client.ts";
import * as connections from "./connections.ts";
import * as projects from "./projects.ts";
import * as runs from "./runs.ts";
import { freshDatabase } from "./testing.ts";
import * as watches from "./watches.ts";

let connection: Connection;
const tool = { id: "appstore-search", version: 1 };
const input = { term: "uv index", country: "us", limit: 50 };

beforeAll(async () => {
  connection = connect(await freshDatabase("db"));
});
afterAll(() => connection?.close());

const queue = async (projectId: string | null = null, at = new Date()) =>
  (
    await runs.insert(connection.db, [
      {
        toolId: tool.id,
        toolVersion: tool.version,
        input,
        inputKey: await inputKey(tool, input),
        trigger: "manual",
        projectId,
        queuedAt: at,
      },
    ])
  )[0];

describe("the migrations", () => {
  it("build every table from empty", async () => {
    const { rows } = await connection.db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      "account",
      "action",
      "agent",
      "agreement_acceptance",
      "attribution",
      "change",
      "channel_measurement",
      "connection",
      "creator",
      "creator_account",
      "creator_channel",
      "creator_code",
      "creator_note",
      "creator_program",
      "creator_session",
      "creator_user",
      "creator_verification",
      "deal",
      "earning",
      "email",
      "experiment",
      "fact",
      "hold",
      "import",
      "link",
      "listing",
      "listing_version",
      "mailbox",
      "message",
      "moment",
      "payee",
      "payout",
      "portal_limit",
      "post",
      "post_check",
      "program_offer",
      "project",
      "proposal",
      "run",
      "session",
      "statement",
      "subscriber_event",
      "suppression",
      "task",
      "thread",
      "two_factor",
      "user",
      "verification",
      "watch",
    ]);
  });
});

describe("runs", () => {
  it("file into a project later", async () => {
    const tidewise = await projects.create(connection.db, {
      slug: "tidewise-file",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us"], competitors: [], terms: [] },
    });
    const run = await queue();
    expect(run?.projectId).toBeNull();
    const filed = await runs.file(connection.db, run?.id ?? "", tidewise.id);
    expect(filed?.projectId).toBe(tidewise.id);
  });

  it("find the previous run that asked the same and succeeded", async () => {
    const t = Date.now() - 60_000;
    const first = await queue(null, new Date(t));
    const failed = await queue(null, new Date(t + 1000));
    const second = await queue(null, new Date(t + 2000));
    if (!first || !failed || !second) throw new Error("no runs");
    await runs.succeed(connection.db, first.id, { apps: [] });
    await runs.fail(connection.db, failed.id, "no");
    expect((await runs.previous(connection.db, second))?.id).toBe(first.id);
    expect(await runs.previous(connection.db, first)).toBeUndefined();
  });

  it("list newest first, filtered, a page at a time", async () => {
    const all = await runs.list(connection.db, { limit: 100 });
    const page = await runs.list(connection.db, { limit: 2 });
    expect(page.runs.map((r) => r.id)).toEqual(all.runs.slice(0, 2).map((r) => r.id));
    const next = await runs.list(connection.db, { limit: 2, cursor: page.nextCursor ?? "" });
    expect(next.runs.map((r) => r.id)).toEqual(all.runs.slice(2, 4).map((r) => r.id));
    expect((await runs.list(connection.db, { limit: 100, q: "UV IND" })).runs).toHaveLength(
      all.runs.length,
    );
    expect((await runs.list(connection.db, { limit: 100, q: "sunscreen" })).runs).toHaveLength(0);
    expect((await runs.list(connection.db, { limit: 100, projectId: null })).runs).toHaveLength(
      all.runs.length - 1,
    );
    expect((await runs.list(connection.db, { limit: 100, status: "failed" })).runs).toHaveLength(1);
  });

  it("give every run that asked the same and succeeded, newest first, up to a limit", async () => {
    const asked = { term: "uv widget", country: "au", limit: 50 };
    const at = Date.now() - 120_000;
    const made = await runs.insert(
      connection.db,
      await Promise.all(
        [asked, asked, asked, asked, { ...asked, country: "nz" }].map(async (i, n) => ({
          toolId: tool.id,
          toolVersion: tool.version,
          input: i,
          inputKey: await inputKey(tool, i),
          trigger: "manual" as const,
          queuedAt: new Date(at + n * 1000),
        })),
      ),
    );
    const [first, failed, second, third, elsewhere] = made;
    if (!first || !failed || !second || !third || !elsewhere) throw new Error("no runs");
    for (const r of [first, second, third, elsewhere]) {
      await runs.succeed(connection.db, r.id, { apps: [] });
    }
    await runs.fail(connection.db, failed.id, "no");
    // From the oldest run: the history is the same, its newer runs included.
    expect((await runs.history(connection.db, first)).map((r) => r.id)).toEqual([
      third.id,
      second.id,
      first.id,
    ]);
    expect((await runs.history(connection.db, first, 2)).map((r) => r.id)).toEqual([
      third.id,
      second.id,
    ]);
    expect(runs.HISTORY_LIMIT).toBe(90);
  });
});

describe("watches", () => {
  it("group their runs into firings and keep them when deleted", async () => {
    const watch = await watches.create(connection.db, {
      name: "two terms",
      toolId: tool.id,
      inputs: [input, { ...input, term: "sunscreen" }],
      cron: "0 7 * * *",
      timezone: "America/Chicago",
    });
    const at = new Date();
    const made = await runs.insert(
      connection.db,
      await Promise.all(
        watch.inputs.map(async (i) => ({
          toolId: tool.id,
          toolVersion: 1,
          input: i,
          inputKey: await inputKey(tool, i),
          trigger: "watch" as const,
          watchId: watch.id,
          queuedAt: at,
        })),
      ),
    );
    const [firing] = await watches.firings(connection.db, watch.id);
    expect(firing?.firedAt).toEqual(at);
    expect(firing?.runs.map((r) => r.id).sort()).toEqual(made.map((r) => r.id).sort());
    const listed = (await watches.list(connection.db)).find((w) => w.id === watch.id);
    expect(listed?.lastFiredAt).toEqual(at);

    await watches.remove(connection.db, watch.id);
    const kept = await runs.get(connection.db, made[0]?.id ?? "");
    expect(kept?.watchId).toBeNull();
  });
});

describe("connections", () => {
  const sealed = { ciphertext: "c2VhbGVk", version: 1 };

  it("keep the stored secret when saved without one, and start over unchecked", async () => {
    const tidewise = await projects.create(connection.db, {
      slug: "tidewise-connections",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us"], competitors: [], terms: [] },
    });
    const at = (kind = "revenuecat") => [connection.db, tidewise.id, kind] as const;

    const first = await connections.save(connection.db, {
      projectId: tidewise.id,
      kind: "revenuecat",
      settings: { projectId: "proj1" },
      secret: sealed,
    });
    expect(first).toMatchObject({ status: "unchecked", hasSecret: true });
    expect(first).not.toHaveProperty("secret");

    await connections.record(...at(), { status: "failing", error: "refused" });
    const again = await connections.save(connection.db, {
      projectId: tidewise.id,
      kind: "revenuecat",
      settings: { projectId: "proj2" },
    });
    expect(again).toMatchObject({
      settings: { projectId: "proj2" },
      status: "unchecked",
      lastError: null,
      hasSecret: true,
    });
    expect(await connections.sealedOf(...at())).toEqual({
      settings: { projectId: "proj2" },
      secret: sealed,
      webhookSecret: null,
    });
  });

  it("keep the webhook's secret apart: a new key leaves it, and it changes no status", async () => {
    const [tidewise] = (await projects.list(connection.db)).filter(
      (p) => p.slug === "tidewise-connections",
    );
    if (!tidewise) throw new Error("no project");
    const hook = { ciphertext: "aG9vaw==", version: 1 };
    const made = await connections.saveWebhookSecret(
      connection.db,
      tidewise.id,
      "revenuecat",
      hook,
    );
    expect(made).toMatchObject({ hasSecret: true, hasWebhookSecret: true, status: "unchecked" });
    expect(made).not.toHaveProperty("webhookSecret");

    const key = { ciphertext: "bmV3a2V5", version: 1 };
    await connections.save(connection.db, {
      projectId: tidewise.id,
      kind: "revenuecat",
      settings: { projectId: "proj2" },
      secret: key,
    });
    expect(await connections.sealedOf(connection.db, tidewise.id, "revenuecat")).toMatchObject({
      secret: key,
      webhookSecret: hook,
    });
    expect(
      await connections.saveWebhookSecret(connection.db, tidewise.id, "app-store-connect", hook),
    ).toBeUndefined();

    await connections.save(connection.db, {
      projectId: tidewise.id,
      kind: "search-console",
      settings: { siteUrl: "sc-domain:example.com" },
    });
    expect(
      (await connections.sealedOf(connection.db, tidewise.id, "search-console"))?.secret,
    ).toBeNull();
    expect((await connections.list(connection.db, tidewise.id)).map((c) => c.kind)).toEqual([
      "revenuecat",
      "search-console",
    ]);
  });

  it("record a check, and list every failing one with its project", async () => {
    const [tidewise] = (await projects.list(connection.db)).filter(
      (p) => p.slug === "tidewise-connections",
    );
    if (!tidewise) throw new Error("no project");
    await connections.record(connection.db, tidewise.id, "revenuecat", {
      status: "failing",
      error: "401",
    });
    const failing = await connections.withStatus(connection.db, "failing");
    expect(failing.map((c) => [c.kind, c.project.slug, c.lastError])).toEqual([
      ["revenuecat", "tidewise-connections", "401"],
    ]);
    expect(failing[0]?.lastCheckedAt).toBeInstanceOf(Date);

    expect((await connections.remove(connection.db, tidewise.id, "revenuecat"))?.kind).toBe(
      "revenuecat",
    );
    expect(await connections.get(connection.db, tidewise.id, "revenuecat")).toBeUndefined();
    expect(await connections.withStatus(connection.db, "failing")).toEqual([]);
  });

  it("refuse a ciphertext without the version of its key", async () => {
    await expect(
      connection.db.execute(
        sql`insert into connection (project_id, kind, settings, secret) select id, 'x', '{}', 'c' from project limit 1`,
      ),
    ).rejects.toMatchObject({ cause: { constraint: "connection_secret_sealed" } });
  });
});
