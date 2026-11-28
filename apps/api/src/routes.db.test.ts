import { revenueCat } from "@piggy/connector-revenuecat";
import { defineImporter } from "@piggy/core";
import { type Connection, connect, imports, ledger, openQueue, type Queue, runs } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { jsonLog } from "@piggy/secrets";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { TEST_ZONE, testServices } from "./testing.ts";

let connection: Connection;
let queue: Queue;
let app: ReturnType<typeof createApp>;
/** Every line the api's log wrote. */
const logged: string[] = [];
/** What the next check's service answers; the network is never reached. */
let service: typeof fetch = async () => Response.json({ items: [] });

/** The test's own importer, never in the production list. */
const fixture = defineImporter(revenueCat, {
  currencies: ["USD"],
  title: "Fixture",
  metrics: ["subs.active"],
  events: ["purchased"],
  ready: (settings) =>
    settings.projectId !== "waiting" || "Tidewise has no RevenueCat project yet.",
  async *run() {},
});

beforeAll(async () => {
  const url = await freshDatabase("api");
  connection = connect(url);
  queue = await openQueue(url, "producer", TEST_ZONE);
  app = createApp(
    testServices(connection.db, {
      queue,
      importers: [fixture],
      fetch: (input, init) => service(input, init),
      log: jsonLog((line) => logged.push(line)),
    }),
  );
});

afterAll(async () => {
  await queue?.stop();
  await connection?.close();
});

const call = async <T>(method: string, path: string, body?: unknown) => {
  const response = await app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as T };
};

type RunBody = { run: { id: string; projectId: string | null; status: string; inputKey: string } };

const search = { term: "uv index", country: "us" };

describe("the api, on a database", () => {
  let tidewise: { id: string };

  it("makes a project", async () => {
    const made = await call<{ project: { id: string } }>("POST", "/api/projects", {
      slug: "tidewise",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us", "au"], terms: ["uv index", "sunscreen"] },
    });
    expect(made.status).toBe(201);
    tidewise = made.body.project;
    const tools = await call<{ tools: { id: string; prefill: unknown }[] }>(
      "GET",
      "/api/tools?project=tidewise",
    );
    expect(tools.body.tools[0]?.prefill).toEqual({ term: "uv index", country: "us" });
  });

  it("files a run into a project later", async () => {
    const made = await call<RunBody>("POST", "/api/runs", {
      toolId: "appstore-search",
      input: search,
    });
    expect(made.status).toBe(201);
    expect(made.body.run).toMatchObject({ status: "queued", projectId: null });
    const filed = await call<RunBody>("PATCH", `/api/runs/${made.body.run.id}`, {
      projectId: tidewise.id,
    });
    expect(filed.body.run.projectId).toBe(tidewise.id);
    const inTidewise = await call<{ runs: { id: string }[] }>("GET", "/api/runs?project=tidewise");
    expect(inTidewise.body.runs.map((r) => r.id)).toEqual([made.body.run.id]);
    const none = await call<{ runs: unknown[] }>("GET", "/api/runs?project=none");
    expect(none.body.runs).toHaveLength(0);
  });

  it("finds the previous run with the same input", async () => {
    const first = await call<RunBody>("POST", "/api/runs", {
      toolId: "appstore-search",
      input: search,
    });
    await runs.succeed(connection.db, first.body.run.id, { apps: [] });
    // The same question, written in another key order and with the default spelled out.
    const second = await call<RunBody>("POST", "/api/runs", {
      toolId: "appstore-search",
      input: { limit: 50, country: "us", term: " uv index " },
    });
    expect(second.body.run.inputKey).toBe(first.body.run.inputKey);
    const previous = await call<{ previous: { id: string } | null }>(
      "GET",
      `/api/runs/${second.body.run.id}/previous`,
    );
    expect(previous.body.previous?.id).toBe(first.body.run.id);
    const none = await call<{ previous: null }>("GET", `/api/runs/${first.body.run.id}/previous`);
    expect(none.body.previous).toBeNull();
  });

  it("gives a run's history: every succeeded run with the same input, newest first", async () => {
    const asked = { term: "uv history", country: "nz" };
    const first = await call<RunBody>("POST", "/api/runs", {
      toolId: "appstore-search",
      input: asked,
    });
    const second = await call<RunBody>("POST", "/api/runs", {
      toolId: "appstore-search",
      input: asked,
    });
    const waiting = await call<RunBody>("POST", "/api/runs", {
      toolId: "appstore-search",
      input: asked,
    });
    await runs.succeed(connection.db, first.body.run.id, { apps: [] });
    await runs.succeed(connection.db, second.body.run.id, { apps: [] });
    const history = await call<{ history: { id: string }[] }>(
      "GET",
      `/api/runs/${waiting.body.run.id}/history`,
    );
    expect(history.status).toBe(200);
    expect(history.body.history.map((r) => r.id)).toEqual([second.body.run.id, first.body.run.id]);
    const missing = await call("GET", "/api/runs/00000000-0000-4000-8000-000000000000/history");
    expect(missing.status).toBe(404);
  });

  it("keeps a watch's schedule in step with the watch", async () => {
    const made = await call<{ watch: { id: string } }>("POST", "/api/watches", {
      name: "morning",
      toolId: "appstore-search",
      inputs: [search],
      projectId: tidewise.id,
      cron: "0 7 * * *",
      timezone: "America/Chicago",
    });
    expect(made.status).toBe(201);
    const id = made.body.watch.id;
    expect(await queue.scheduleOf(id)).toEqual({ cron: "0 7 * * *", timezone: "America/Chicago" });

    await call("PATCH", `/api/watches/${id}`, { cron: "30 6 * * *", timezone: "Australia/Sydney" });
    expect(await queue.scheduleOf(id)).toEqual({
      cron: "30 6 * * *",
      timezone: "Australia/Sydney",
    });

    await call("PATCH", `/api/watches/${id}`, { enabled: false });
    expect(await queue.scheduleOf(id)).toBeNull();

    await call("PATCH", `/api/watches/${id}`, { enabled: true });
    expect(await queue.scheduleOf(id)).not.toBeNull();

    const deleted = await call("DELETE", `/api/watches/${id}`);
    expect(deleted.status).toBe(200);
    expect(await queue.scheduleOf(id)).toBeNull();
  });
});

describe("a project's currency, through the api", () => {
  it("is kept as the project's settings are saved, and refused when it isn't a currency", async () => {
    const context = { countries: ["de"], competitors: [], terms: [], currency: "eur" };
    const made = await call<{ project: { context: { currency?: string } } }>(
      "POST",
      "/api/projects",
      { slug: "ebbtide", name: "Ebbtide", hue: "teal", context },
    );
    expect(made.body.project.context.currency).toBe("EUR");
    const saved = await call<{ project: { context: { currency?: string } } }>(
      "PATCH",
      "/api/projects/ebbtide",
      { name: "Ebbtide EU", context: { ...context, currency: "EUR" } },
    );
    expect(saved.body.project.context.currency).toBe("EUR");
    expect(
      (
        await call("PATCH", "/api/projects/ebbtide", {
          context: { ...context, currency: "DOLLARS" },
        })
      ).status,
    ).toBe(400);
  });
});

describe("a project's connections, through the api", () => {
  const apiKey = "sk_apitest0123456789abcdef";
  const bodies: string[] = [];
  const send = async <T>(method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    bodies.push(text);
    return { status: response.status, body: JSON.parse(text) as T };
  };
  type View = {
    kind: string;
    saved: boolean;
    settings: Record<string, unknown>;
    hasSecret: boolean;
    status: string;
    lastError: string | null;
  };
  const base = "/api/projects/tidewise/connections";

  it("lists every connector kind, none saved", async () => {
    const listed = await send<{ connections: View[] }>("GET", base);
    expect(listed.body.connections.map((c) => [c.kind, c.saved, c.status])).toEqual([
      ["app-store-connect", false, "unchecked"],
      ["revenuecat", false, "unchecked"],
      ["search-console", false, "unchecked"],
      ["mercury", false, "unchecked"],
      ["gmail", false, "unchecked"],
      ["ses", false, "unchecked"],
    ]);
  });

  it("names each field the connector refuses", async () => {
    const refused = await send<{ issues: { field: string }[] }>("PUT", `${base}/revenuecat`, {
      settings: { projectId: "" },
      secret: { apiKey: "pk_public" },
    });
    expect(refused.status).toBe(400);
    expect(refused.body.issues.map((i) => i.field)).toEqual([
      "settings.projectId",
      "secret.apiKey",
    ]);
    expect((await send("PUT", `${base}/nope`, { settings: {} })).status).toBe(404);
    expect((await send("GET", "/api/projects/nobody/connections")).status).toBe(404);
  });

  it("saves a secret it never gives back, and keeps it when saved without one", async () => {
    const saved = await send<{ connection: View }>("PUT", `${base}/revenuecat`, {
      settings: { projectId: "proj1" },
      secret: { apiKey },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.connection).toMatchObject({
      saved: true,
      hasSecret: true,
      status: "unchecked",
    });

    const again = await send<{ connection: View }>("PUT", `${base}/revenuecat`, {
      settings: { projectId: "proj2" },
    });
    expect(again.body.connection).toMatchObject({
      settings: { projectId: "proj2" },
      hasSecret: true,
    });

    // The check opens the kept secret: the service sees it as the bearer token.
    let sent: string | null = null;
    service = async (_url, init) => {
      sent = new Headers(init?.headers).get("authorization");
      return Response.json({ items: [] });
    };
    const checked = await send<{ connection: View }>("POST", `${base}/revenuecat/check`);
    expect(checked.body.connection).toMatchObject({ status: "ok", lastError: null });
    expect(sent).toBe(`Bearer ${apiKey}`);
  });

  it("records a failing check with its error, and lists it for home", async () => {
    service = async () => {
      throw new Error(`socket hang up; request had Authorization: Bearer ${apiKey}`);
    };
    const failing = await send<{ connection: View }>("POST", `${base}/revenuecat/check`);
    expect(failing.body.connection.status).toBe("failing");
    expect(failing.body.connection.lastError).toMatch(
      /^The service is unavailable\. Error: socket hang up/,
    );
    const home = await send<{ connections: { kind: string; project: { slug: string } }[] }>(
      "GET",
      "/api/connections/failing",
    );
    expect(home.body.connections.map((c) => [c.kind, c.project.slug])).toEqual([
      ["revenuecat", "tidewise"],
    ]);
  });

  it("answers a check with nothing to check with as not connected", async () => {
    await send("PUT", `${base}/search-console`, {
      settings: { siteUrl: "sc-domain:example.com" },
    });
    const none = await send<{ error: string; why: string }>("POST", `${base}/search-console/check`);
    expect(none).toEqual({ status: 409, body: { error: "not connected", why: "no-secret" } });
  });

  it("removes a connection", async () => {
    const removed = await send<{ connection: View }>("DELETE", `${base}/revenuecat`);
    expect(removed.body.connection).toMatchObject({ kind: "revenuecat", saved: false });
    expect((await send("DELETE", `${base}/revenuecat`)).status).toBe(404);
  });

  it("never gives the secret in a response, or writes it in the log", () => {
    expect(bodies.length).toBeGreaterThan(5);
    for (const body of bodies) expect(body).not.toContain(apiKey);
    expect(logged.some((line) => line.includes("connection checked"))).toBe(true);
    for (const line of logged) expect(line).not.toContain(apiKey);
  });
});

describe("a project's imports, through the api", () => {
  type Row = { source: string; runnable: true | string; scheduled: true | string };
  const base = "/api/projects/tidewise";
  const connections = `${base}/connections`;
  let projectId: string;
  const schedule = () => queue.importScheduleOf({ projectId, source: "revenuecat" });

  it("list every source, none ready", async () => {
    const project = await call<{ project: { id: string } }>("GET", base);
    projectId = project.body.project.id;
    const listed = await call<{ imports: Row[] }>("GET", `${base}/imports`);
    expect(listed.body.imports.map((row) => [row.source, row.runnable])).toEqual([
      ["app-store-connect", "Piggy can't import App Store Connect yet."],
      ["revenuecat", "Connect RevenueCat first."],
      ["search-console", "Piggy can't import Search Console yet."],
    ]);
  });

  it("answer Run now with the importer's sentence while it isn't ready", async () => {
    await call("PUT", `${connections}/revenuecat`, {
      settings: { projectId: "waiting" },
      secret: { apiKey: "sk_imports0123456789abcdef" },
    });
    const refused = await call<{ reason: string }>("POST", `${base}/imports/revenuecat`);
    expect(refused).toEqual({
      status: 409,
      body: { error: "not ready", reason: "Tidewise has no RevenueCat project yet." },
    });
    // Its check passes, yet it isn't ready: still no schedule.
    service = async () => Response.json({ items: [] });
    await call("POST", `${connections}/revenuecat/check`);
    expect(await schedule()).toBeNull();
  });

  it("schedules a connection when its check passes, and unschedules it as it is saved or removed", async () => {
    await call("PUT", `${connections}/revenuecat`, { settings: { projectId: "proj1" } });
    // Saved, so unchecked again: no schedule until the check passes.
    expect(await schedule()).toBeNull();
    await call("POST", `${connections}/revenuecat/check`);
    expect(await schedule()).toEqual({ cron: "30 6 * * *", timezone: "America/Chicago" });

    const started = await call<{ import: { id: string; status: string; trigger: string } }>(
      "POST",
      `${base}/imports/revenuecat`,
    );
    expect(started.status).toBe(202);
    expect(started.body.import).toMatchObject({ status: "queued", trigger: "manual" });
    const listed = await call<{ imports: (Row & { last: { id: string } | null })[] }>(
      "GET",
      `${base}/imports`,
    );
    expect(listed.body.imports[1]).toMatchObject({
      runnable: true,
      scheduled: true,
      last: { id: started.body.import.id },
    });

    await call("DELETE", `${connections}/revenuecat`);
    expect(await schedule()).toBeNull();
  });
});

describe("a project's ledger, through the api", () => {
  const base = "/api/projects/tidewise/ledger";

  it("gives a metric's series, and the summary computed from the ledger", async () => {
    const project = await call<{ project: { id: string } }>("GET", "/api/projects/tidewise");
    const projectId = project.body.project.id;
    const written = await imports.create(connection.db, {
      projectId,
      source: "app-store-connect",
      window: { from: "2026-10-26", until: "2026-10-27" },
      trigger: "manual",
    });
    const from = { projectId, source: "app-store-connect", importId: written.id };
    await ledger.writeBatch(connection.db, from, [
      {
        kind: "fact",
        metric: "store.impressions",
        day: "2026-10-26",
        dims: { country: "us" },
        value: 600,
      },
      {
        kind: "fact",
        metric: "store.impressions",
        day: "2026-10-27",
        dims: { country: "au" },
        value: 400,
      },
      {
        kind: "fact",
        metric: "store.downloads",
        day: "2026-10-27",
        dims: { country: "us" },
        value: 50,
      },
    ]);

    const byCountry = await call<{ series: { lines: { key: string; points: unknown[] }[] } }>(
      "GET",
      `${base}/series?metric=store.impressions&from=2026-10-01&until=2026-10-31&grain=week&by=country`,
    );
    expect(byCountry.body.series.lines).toEqual([
      { key: "au", points: [{ period: "2026-10-26", value: 400 }] },
      { key: "us", points: [{ period: "2026-10-26", value: 600 }] },
    ]);

    const summary = await call<{
      funnel: { key: string; count: number | null; definition: string | null }[];
      subscriptions: {
        active: { value: number | null; definition: string };
        ltvEstimate: { value: unknown };
      };
      cohorts: { grain: string; held: boolean };
      definitions: Record<string, { title: string; sentence: string }>;
    }>("GET", `${base}/summary?from=2026-10-26&until=2026-10-27`);
    expect(summary.status).toBe(200);
    expect(summary.body.funnel.map((step) => [step.key, step.count])).toEqual([
      ["impressions", 1000],
      ["page_views", null],
      ["downloads", 50],
      ["trials", null],
      ["paid", null],
    ]);
    // No source of subscriptions has imported: unknown, never 0.
    expect(summary.body.subscriptions.active.value).toBeNull();
    expect(summary.body.subscriptions.ltvEstimate.value).toBeNull();
    expect(summary.body.cohorts).toMatchObject({ grain: "week", held: false });

    // Each number names its definition, and the definitions come with them.
    const { definitions } = summary.body;
    expect(summary.body.funnel[0]?.definition).toBe("funnel.impressions");
    // Never imported, so the ledger can't see a refund: the count would be RevenueCat's own.
    expect(definitions[summary.body.subscriptions.active.definition]).toEqual({
      title: "Active subscriptions",
      sentence:
        "The active subscriptions RevenueCat's charts counted on the window's last day they reported.",
    });
    expect(Object.keys(definitions)).toContain("subs.churn.charts");
  });

  it("says which of the window's days a source that has imported is missing", async () => {
    const project = await call<{ project: { id: string } }>("GET", "/api/projects/tidewise");
    const projectId = project.body.project.id;
    const window = { from: "2026-10-26", until: "2026-10-26" };
    const queued = await imports.create(connection.db, {
      projectId,
      source: "revenuecat",
      window,
      trigger: "manual",
    });
    const from = { projectId, source: "revenuecat", importId: queued.id };
    await ledger.writeBatch(connection.db, from, [
      { kind: "fact", metric: "subs.active", day: "2026-10-26", dims: {}, value: 3 },
    ]);
    await imports.succeed(connection.db, queued.id, 1);

    type Freshness = {
      freshness: {
        source: string;
        title: string;
        lastImport: { windowUntil: string } | null;
        through: string | null;
        missing: string[];
      }[];
    };
    const summary = await call<Freshness>(
      "GET",
      `${base}/summary?from=2026-10-26&until=2026-10-28`,
    );
    expect(summary.body.freshness).toEqual([
      {
        source: "revenuecat",
        title: "Fixture",
        lastImport: expect.objectContaining({ windowUntil: "2026-10-26" }),
        through: "2026-10-26",
        missing: ["2026-10-27", "2026-10-28"],
      },
    ]);
  });
});
