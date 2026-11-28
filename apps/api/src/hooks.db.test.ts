import { addDays, dayOf } from "@piggy/core";
import { type Connection, connect, imports, ledger, schema } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { replayFetch } from "@piggy/fetch";
import { RECORDED_PROJECT, RECORDED_WINDOW, revenueCatImporter } from "@piggy/importer-revenuecat";
import { writeImport } from "@piggy/imports";
import { jsonLog } from "@piggy/secrets";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import type { Services } from "./services.ts";
import { testServices } from "./testing.ts";

let connection: Connection;
let services: Services;
let app: ReturnType<typeof createApp>;
let projectId: string;
/** Every line the api's log wrote. */
const logged: string[] = [];
/** Every body the api answered with. */
const bodies: string[] = [];

const apiKey = "sk_hooks0123456789abcdef";
const signingSecret = "whsec_hooks0123456789";
const hook = "/api/hooks/revenuecat/tidewise";
const DAY = 86_400_000;
const now = Date.now();

beforeAll(async () => {
  connection = connect(await freshDatabase("hooks"));
  services = testServices(connection.db, {
    importers: [revenueCatImporter],
    log: jsonLog((line) => logged.push(line)),
  });
  app = createApp(services);
  const made = await call("POST", "/api/projects", {
    slug: "tidewise",
    name: "Tidewise",
    hue: "amber",
    context: { countries: ["us"], terms: [] },
  });
  projectId = (made.body as { project: { id: string } }).project.id;
});
afterAll(() => connection?.close());

const call = async (method: string, path: string, body?: unknown, headers = {}) => {
  const response = await app.request(path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await response.text();
  bodies.push(text);
  return { status: response.status, body: JSON.parse(text) as unknown };
};

/** One delivery's body, as RevenueCat's "Event Types and Fields" page lays it out. */
const event = (fields: Record<string, unknown> = {}) => ({
  api_version: "1.0",
  event: {
    aliases: ["jane.roe@example.com"],
    app_id: "app1a2b3c4",
    app_user_id: "$RCAnonymousID:hooks0001",
    country_code: "US",
    currency: "USD",
    entitlement_ids: ["pro"],
    environment: "PRODUCTION",
    event_timestamp_ms: now - DAY,
    expiration_at_ms: now + 29 * DAY,
    id: "EVT-HOOK-1",
    original_app_user_id: "jane.roe@example.com",
    original_transaction_id: "2000000799999001",
    period_type: "NORMAL",
    price: 9.99,
    product_id: "tidewise.monthly",
    purchased_at_ms: now - DAY,
    store: "APP_STORE",
    subscriber_attributes: {
      $email: { updated_at_ms: now, value: "jane.roe@example.com" },
      $displayName: { updated_at_ms: now, value: "Jane Roe" },
    },
    transaction_id: "2000000799999001",
    type: "INITIAL_PURCHASE",
    ...fields,
  },
});

const events = () => ledger.events(connection.db, projectId, { until: new Date(now + 60 * DAY) });
const webhookImports = async () =>
  (await connection.db.select().from(schema.ledgerImport)).filter((i) => i.trigger === "webhook");

let authorization = "";
const deliver = (body: unknown, headers: Record<string, string> = { authorization }) =>
  call("POST", hook, body, headers);

describe("RevenueCat's webhook, before it is set up", () => {
  it("is refused without its header, and writes nothing", async () => {
    expect((await deliver(event(), {})).status).toBe(401);
    expect((await deliver(event(), { authorization: "Bearer guess" })).status).toBe(401);
    expect(await events()).toEqual([]);
    expect(await webhookImports()).toEqual([]);
  });

  it("makes its header only once the key is saved, and gives it this once", async () => {
    const path = "/api/projects/tidewise/connections/revenuecat";
    expect(await call("POST", `${path}/webhook`)).toEqual({
      status: 409,
      body: { error: "not connected", why: "none" },
    });
    await call("PUT", path, { settings: { projectId: RECORDED_PROJECT } });
    expect(await call("POST", `${path}/webhook`)).toEqual({
      status: 409,
      body: { error: "not connected", why: "no-secret" },
    });
    await call("PUT", path, { settings: { projectId: RECORDED_PROJECT }, secret: { apiKey } });
    const made = await call("POST", `${path}/webhook`);
    expect(made.status).toBe(200);
    ({ authorization } = made.body as { authorization: string });
    expect(authorization).toMatch(/^[\w-]{43}$/);
    expect(
      (await call("POST", "/api/projects/tidewise/connections/search-console/webhook")).status,
    ).toBe(404);

    // Listed again: made, at its path, with no URL while Piggy has no public address.
    const listed = await call("GET", "/api/projects/tidewise/connections");
    const text = JSON.stringify(listed.body);
    expect(text).not.toContain(authorization);
    const revenueCat = (listed.body as { connections: { kind: string; webhook: unknown }[] })
      .connections[1];
    expect(revenueCat?.webhook).toMatchObject({ made: true, path: hook, url: null });
  });

  it("still refuses a delivery for a project it doesn't know, or a source without a webhook", async () => {
    expect(
      (await call("POST", "/api/hooks/revenuecat/nobody", event(), { authorization })).status,
    ).toBe(401);
    expect(
      (await call("POST", "/api/hooks/search-console/tidewise", event(), { authorization })).status,
    ).toBe(404);
  });
});

describe("RevenueCat's webhook, set up", () => {
  it("stores an event and answers 200, as an import of its own with the webhook trigger", async () => {
    expect(await deliver(event())).toEqual({ status: 200, body: { ok: true } });
    expect((await events()).map((e) => [e.eventId, e.type, e.price, e.environment])).toEqual([
      ["txn:2000000799999001", "purchased", 9.99, "production"],
    ]);
    expect(await webhookImports()).toMatchObject([{ status: "succeeded", rowsWritten: 1 }]);
  });

  it("ignores a redelivery of the same event, and still answers 200", async () => {
    expect(await deliver(event())).toEqual({ status: 200, body: { ok: true } });
    expect(await events()).toHaveLength(1);
    expect((await webhookImports()).map((i) => i.rowsWritten).sort()).toEqual([0, 1]);
  });

  it("keeps nothing about the person: no email or name in the stored row or any log line", async () => {
    const stored = JSON.stringify(await events());
    for (const word of ["jane.roe@example.com", "Jane Roe"]) {
      expect(stored).not.toContain(word);
      for (const line of logged) expect(line).not.toContain(word);
    }
    expect(logged.some((line) => line.includes("delivery received"))).toBe(true);
  });

  it("keeps a test event out of the ledger, counted in the import's log line", async () => {
    expect((await deliver(event({ type: "TEST", id: "EVT-TEST" }))).status).toBe(200);
    const line = logged.findLast((l) => l.includes("delivery received"));
    expect(JSON.parse(line ?? "{}")).toMatchObject({ rowsWritten: 0, skipped: ["TEST"] });
    expect(await events()).toHaveLength(1);
  });

  it("answers a body it can't read with 400, and writes nothing", async () => {
    const before = (await webhookImports()).length;
    expect((await deliver("{not json")).status).toBe(400);
    expect((await deliver({ event: { id: "x", type: "RENEWAL" } })).status).toBe(400);
    expect((await webhookImports()).length).toBe(before);
  });

  it("stores a sandbox event, and the summary leaves it out unless asked", async () => {
    const sandbox = event({
      id: "EVT-HOOK-SANDBOX",
      app_user_id: "$RCAnonymousID:hooks0002",
      transaction_id: "2000000799999002",
      environment: "SANDBOX",
    });
    expect((await deliver(sandbox)).status).toBe(200);
    expect((await events()).map((e) => e.environment)).toEqual(["production", "sandbox"]);

    const window = `from=${addDays(dayOf(new Date(now)), -7)}&until=${dayOf(new Date(now))}`;
    // MRR reads the payments, which the events hold. (The active count waits for a month of
    // the webhook's refunds, and reads RevenueCat's chart until then.)
    type Summary = { subscriptions: { mrr: { value: number; basis: string } } };
    const counted = await call("GET", `/api/projects/tidewise/ledger/summary?${window}`);
    expect((counted.body as Summary).subscriptions.mrr).toMatchObject({ basis: "events" });
    expect((counted.body as Summary).subscriptions.mrr.value).toBeCloseTo(9.99);
    const asked = await call("GET", `/api/projects/tidewise/ledger/summary?${window}&sandbox=true`);
    expect((asked.body as Summary).subscriptions.mrr.value).toBeCloseTo(19.98);
  });

  it("checks RevenueCat's signature once its signing secret is saved with the key", async () => {
    await call("PUT", "/api/projects/tidewise/connections/revenuecat", {
      settings: { projectId: RECORDED_PROJECT },
      secret: { apiKey, webhookSigningSecret: signingSecret },
    });
    const body = JSON.stringify(event({ id: "EVT-HOOK-SIGNED", type: "UNCANCELLATION" }));
    expect((await deliver(body)).status).toBe(401);

    const t = String(Math.floor(Date.now() / 1000));
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(signingSecret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${body}`));
    const v1 = Buffer.from(mac).toString("hex");
    const signed = { authorization, "x-revenuecat-webhook-signature": `t=${t},v1=${v1}` };
    expect((await deliver(body, signed)).status).toBe(200);
    expect((await events()).map((e) => e.eventId)).toContain("evt:EVT-HOOK-SIGNED");
  });

  it("never gives its header back, or writes it in the log", () => {
    // The one body that carries it is the answer that made it.
    expect(bodies.filter((body) => body.includes(authorization))).toHaveLength(1);
    for (const line of logged) expect(line).not.toContain(authorization);
  });
});

describe("one happening, whichever path saw it", () => {
  it("writes one row for a webhook and a backfill of the same transaction", async () => {
    // Customer B's yearly purchase in the recordings, delivered by the webhook first, with
    // its offer and a word but without the shares, so without its proceeds.
    const yearly = event({
      id: "EVT-HOOK-YEARLY",
      app_user_id: "$RCAnonymousID:9a8b7c6d5e4f40312a1b0c9d8e7f6a5b",
      transaction_id: "2000000700000004",
      product_id: "tidewise.yearly",
      purchased_at_ms: Date.parse("2026-10-20T09:00:00Z"),
      price: 59.99,
      offer_code: "partners",
      subscriber_attributes: { $campaign: { updated_at_ms: now, value: "maya" } },
    });
    await call("PUT", "/api/projects/tidewise/connections/revenuecat", {
      settings: { projectId: RECORDED_PROJECT },
      secret: { apiKey },
    });
    expect((await deliver(yearly)).status).toBe(200);

    // Then the daily import, through the one write path, on the replayed replies.
    const queued = await imports.create(connection.db, {
      projectId,
      source: "revenuecat",
      window: RECORDED_WINDOW,
      trigger: "manual",
    });
    const replies = replayFetch((await revenueCatImporter.recordings?.()) ?? []);
    const rows = revenueCatImporter.run(RECORDED_WINDOW, {
      settings: { projectId: RECORDED_PROJECT },
      secret: { apiKey },
      fetch: replies,
      signal: new AbortController().signal,
      log: () => {},
    });
    const done = await writeImport(connection.db, queued, revenueCatImporter, rows);
    expect(done).toMatchObject({ status: "succeeded" });

    const once = (await events()).filter((e) => e.eventId === "txn:2000000700000004");
    expect(once).toHaveLength(1);
    // The webhook saw it first, so its row stands; the backfill filled in only the proceeds.
    expect(once[0]).toMatchObject({
      type: "purchased",
      price: 59.99,
      occurredAt: new Date("2026-10-20T09:00:00Z"),
      offer: "partners",
      campaign: "maya",
      proceeds: 50.99,
    });
  });

  it("fills in the webhook's offer and word on a transaction the backfill saw first, and nothing else", async () => {
    // Customer A's first payment, written by the backfill above with its proceeds (8.49).
    const [before] = (await events()).filter((e) => e.eventId === "txn:2000000700000002");
    expect(before).toMatchObject({
      type: "purchased",
      proceeds: 8.49,
      offer: null,
      campaign: null,
    });

    // Then the webhook, calling it a trial's conversion, with other shares and the creator's word.
    const late = event({
      id: "EVT-HOOK-LATE",
      type: "RENEWAL",
      is_trial_conversion: true,
      app_user_id: "$RCAnonymousID:4f0c2a9d7b1e4c3a8e6d5b2a1c0f9e8d",
      transaction_id: "2000000700000002",
      purchased_at_ms: 1_788_858_000_000,
      price: 9.99,
      tax_percentage: 0.1,
      commission_percentage: 0.15,
      offer_code: "partners",
      subscriber_attributes: {
        $campaign: { updated_at_ms: now, value: "Luna" },
        $email: { updated_at_ms: now, value: "jane.roe@example.com" },
      },
    });
    expect((await deliver(late)).status).toBe(200);

    const once = (await events()).filter((e) => e.eventId === "txn:2000000700000002");
    expect(once).toEqual([
      {
        ...before,
        // Filled in, where the backfill had none:
        offer: "partners",
        campaign: "luna",
      },
    ]);
    // The type, the price, the time and the proceeds stay as the backfill first wrote them.
    expect(once[0]).toMatchObject({
      type: "purchased",
      price: 9.99,
      proceeds: 8.49,
      occurredAt: new Date(1_788_858_000_000),
    });
  });
});
