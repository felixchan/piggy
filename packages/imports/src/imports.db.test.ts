import { revenueCat } from "@piggy/connector-revenuecat";
import { DeliveryRefused, defineImporter, type LedgerRow } from "@piggy/core";
import { type Connection, connect, connections, imports, ledger, projects } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importService } from "./service.ts";
import { writeImport } from "./write.ts";

/** A test's own importer, never in the production list. */
const fixture = defineImporter(revenueCat, {
  currencies: ["USD"],
  title: "Fixture",
  metrics: ["subs.active"],
  events: ["purchased"],
  ready: (settings) =>
    settings.projectId !== "waiting" || "Driftwood has no RevenueCat project yet.",
  async *run() {},
  // A delivery is `{ purchase: <subscriber> }`, or a ping the ledger doesn't keep.
  receive: (body) => {
    const { purchase, ping } = body as { purchase?: string; ping?: true };
    if (ping) return { rows: [], skipped: ["PING"] };
    if (!purchase) throw new DeliveryRefused("not a delivery");
    const row: LedgerRow = {
      kind: "event",
      eventId: `txn:${purchase}`,
      subscriber: purchase,
      type: "purchased",
      environment: "production",
      occurredAt: new Date("2026-10-29T08:00:00Z"),
    };
    return { rows: [row], skipped: [] };
  },
});

const sent: string[] = [];
const synced: { projectId: string; source: string; scheduled: boolean }[] = [];
const settled: string[] = [];

let connection: Connection;
let projectId: string;
let service: ReturnType<typeof importService>;

beforeAll(async () => {
  connection = connect(await freshDatabase("imports"));
  ({ id: projectId } = await projects.create(connection.db, {
    slug: "driftwood",
    name: "Driftwood",
    hue: "amber",
    context: { countries: ["us"], competitors: [], terms: [] },
  }));
  service = importService({
    db: connection.db,
    queue: {
      sendImport: async (id) => {
        sent.push(id);
      },
      syncImport: async (c) => {
        synced.push(c);
      },
      sendSettle: async (id) => {
        settled.push(id);
      },
    },
    importers: [fixture],
    zone: "America/Chicago",
  });
});
afterAll(() => connection?.close());

const active = (day: string, value: number): LedgerRow => ({
  kind: "fact",
  metric: "subs.active",
  day,
  value,
});

const window = { from: "2026-10-23", until: "2026-10-29" };
const range = { from: "2026-10-01", until: "2026-10-31" };

describe("writing an import", () => {
  it("fails, before a row is read, for a project in a currency the importer can't report in", async () => {
    const euros = await projects.create(connection.db, {
      slug: "driftwood-eu",
      name: "Driftwood EU",
      hue: "amber",
      context: { countries: ["de"], competitors: [], terms: [], currency: "EUR" },
    });
    const queued = await imports.create(connection.db, {
      projectId: euros.id,
      source: "revenuecat",
      window,
      trigger: "manual",
    });
    const ended = await writeImport(connection.db, queued, fixture, [active("2026-10-23", 1)]);
    expect(ended).toMatchObject({
      status: "failed",
      rowsWritten: 0,
      error:
        "Error: Fixture reports money in USD, and this project's currency is EUR: Piggy doesn't convert between them.",
    });
  });

  it("fails on a metric the importer didn't declare, and writes nothing of that batch", async () => {
    const queued = await imports.create(connection.db, {
      projectId,
      source: "revenuecat",
      window,
      trigger: "manual",
    });
    const rows: LedgerRow[] = [
      active("2026-10-23", 1),
      active("2026-10-24", 2),
      active("2026-10-25", 3),
      { kind: "fact", metric: "store.downloads", day: "2026-10-25", value: 9 },
    ];
    const ended = await writeImport(connection.db, queued, fixture, rows, 2);
    expect(ended).toMatchObject({
      status: "failed",
      rowsWritten: 2,
      error: 'RowRefused: revenuecat did not declare the metric "store.downloads"',
    });
    expect(ended.startedAt).toBeInstanceOf(Date);
    expect(ended.finishedAt).toBeInstanceOf(Date);
    const facts = await ledger.facts(connection.db, projectId, range);
    expect(facts.map((f) => [f.day, f.value])).toEqual([
      ["2026-10-23", 1],
      ["2026-10-24", 2],
    ]);
  });
});

describe("an import replaces the days it writes", () => {
  /** A project of its own, so the facts below are only these tests'. */
  let tidewise: string;
  const queue = () =>
    imports.create(connection.db, {
      projectId: tidewise,
      source: "revenuecat",
      window,
      trigger: "manual",
    });
  const activeIn = (day: string, country: string, value: number): LedgerRow => ({
    kind: "fact",
    metric: "subs.active",
    day,
    dims: { country },
    value,
  });
  const ledgerLines = async () =>
    (await ledger.facts(connection.db, tidewise, range))
      .map((f) => `${f.day} ${f.dims.country} ${f.value}`)
      .sort();

  beforeAll(async () => {
    ({ id: tidewise } = await projects.create(connection.db, {
      slug: "tidewise",
      name: "Tidewise",
      hue: "teal",
      context: { countries: ["us"], competitors: [], terms: [] },
    }));
    const first = await writeImport(connection.db, await queue(), fixture, [
      activeIn("2026-10-23", "us", 5),
      activeIn("2026-10-23", "au", 2),
      activeIn("2026-10-24", "us", 6),
    ]);
    expect(first.status).toBe("succeeded");
    const webhook = await service.receive(tidewise, "revenuecat", [
      {
        kind: "event",
        eventId: "txn:tide-1",
        subscriber: "anon-tide",
        type: "purchased",
        environment: "production",
        occurredAt: new Date("2026-10-23T08:00:00Z"),
      },
    ]);
    expect(webhook).toMatchObject({ status: "succeeded", rowsWritten: 1 });
  });

  it("removes a dims row the source dropped for a day, and leaves a day it didn't deliver", async () => {
    // The 23rd comes again without Australia's row; the 24th doesn't come at all.
    const again = await writeImport(connection.db, await queue(), fixture, [
      activeIn("2026-10-23", "us", 5),
    ]);
    expect(again).toMatchObject({ status: "succeeded", rowsWritten: 1 });
    expect(await ledgerLines()).toEqual(["2026-10-23 us 5", "2026-10-24 us 6"]);
  });

  it("removes nothing when the import fails", async () => {
    const rows: LedgerRow[] = [
      activeIn("2026-10-24", "au", 1),
      { kind: "fact", metric: "store.downloads", day: "2026-10-24", value: 9 },
    ];
    const failed = await writeImport(connection.db, await queue(), fixture, rows, 1);
    expect(failed).toMatchObject({ status: "failed", rowsWritten: 1 });
    // Its first batch stays, and the 24th's other row with it.
    expect(await ledgerLines()).toEqual(["2026-10-23 us 5", "2026-10-24 au 1", "2026-10-24 us 6"]);
  });

  it("leaves the webhook's events untouched", async () => {
    await writeImport(connection.db, await queue(), fixture, [activeIn("2026-10-23", "us", 7)]);
    const events = await ledger.events(connection.db, tidewise, { until: new Date() });
    expect(events.map((e) => e.eventId)).toEqual(["txn:tide-1"]);
    expect(await ledgerLines()).toEqual(["2026-10-23 us 7", "2026-10-24 au 1", "2026-10-24 us 6"]);
  });
});

describe("a project's imports", () => {
  it("list every source, and say why each can't run yet", async () => {
    const listed = await service.list(projectId);
    expect(listed.map((s) => [s.source, s.importer, s.runnable, s.schedule])).toEqual([
      ["app-store-connect", false, "Piggy can't import App Store Connect yet.", null],
      ["revenuecat", true, "Connect RevenueCat first.", null],
      ["search-console", false, "Piggy can't import Search Console yet.", null],
    ]);
    expect(listed[1]?.last).toMatchObject({ status: "failed", rowsWritten: 2 });
  });

  it("answer Run now with the importer's own sentence when it isn't ready", async () => {
    await connections.save(connection.db, {
      projectId,
      kind: "revenuecat",
      settings: { projectId: "waiting" },
      secret: { ciphertext: "sealed", version: 1 },
    });
    expect(await service.start(projectId, "revenuecat", "manual")).toEqual({
      ok: false,
      reason: "Driftwood has no RevenueCat project yet.",
    });
    expect(await service.start(projectId, "app-store-connect", "manual")).toEqual({
      ok: false,
      reason: "Piggy can't import App Store Connect yet.",
    });
    expect(sent).toEqual([]);
  });

  it("queue a runnable source's window; a schedule's firing waits for the check to pass", async () => {
    await connections.save(connection.db, {
      projectId,
      kind: "revenuecat",
      settings: { projectId: "proj1" },
    });
    expect(await service.start(projectId, "revenuecat", "schedule")).toEqual({
      ok: false,
      reason: "It imports each day once RevenueCat's check passes.",
    });
    const started = await service.start(projectId, "revenuecat", "manual");
    if (!started.ok) throw new Error(started.reason);
    expect(started.import).toMatchObject({
      status: "queued",
      trigger: "manual",
      source: "revenuecat",
    });
    expect(sent).toEqual([started.import.id]);

    expect(await service.sync(projectId, "revenuecat")).toBe(false);
    await connections.record(connection.db, projectId, "revenuecat", { status: "ok", error: null });
    expect(await service.syncAll()).toBe(1);
    expect(synced.at(-1)).toEqual({ projectId, source: "revenuecat", scheduled: true });
    const row = (await service.list(projectId))[1];
    expect(row).toMatchObject({ runnable: true, scheduled: true });
    expect(row?.schedule).toMatchObject({ cron: "30 6 * * *", timezone: "America/Chicago" });
  });

  it("receive a webhook's rows as an import of their own, a redelivery ignored", async () => {
    const event: LedgerRow = {
      kind: "event",
      eventId: "txn:42",
      subscriber: "anon-7",
      type: "purchased",
      price: 4.99,
      environment: "production",
      occurredAt: new Date("2026-10-29T08:00:00Z"),
    };
    const first = await service.receive(projectId, "revenuecat", [event]);
    expect(first).toMatchObject({ trigger: "webhook", status: "succeeded", rowsWritten: 1 });
    const settledHere = () => settled.filter((id) => id === projectId).length;
    expect(settledHere()).toBe(1);
    const again = await service.receive(projectId, "revenuecat", [event]);
    expect(again).toMatchObject({ status: "succeeded", rowsWritten: 0 });
    // A redelivery changed nothing, so nothing is settled again.
    expect(settledHere()).toBe(1);
    const events = await ledger.events(connection.db, projectId, { until: new Date() });
    expect(events.map((e) => e.eventId)).toEqual(["txn:42"]);
  });

  it("read a delivery's body with the source's importer, and say what it didn't keep", async () => {
    expect(service.takesDeliveries("revenuecat")).toBe(true);
    expect(service.takesDeliveries("app-store-connect")).toBe(false);
    expect(await service.deliver(projectId, "app-store-connect", {})).toBeUndefined();

    const delivered = await service.deliver(projectId, "revenuecat", { purchase: "anon-9" });
    expect(delivered).toMatchObject({
      import: { trigger: "webhook", status: "succeeded", rowsWritten: 1 },
      skipped: [],
    });
    const ping = await service.deliver(projectId, "revenuecat", { ping: true });
    expect(ping).toMatchObject({ import: { rowsWritten: 0 }, skipped: ["PING"] });

    const before = (await service.list(projectId))[1]?.last?.id;
    await expect(service.deliver(projectId, "revenuecat", {})).rejects.toBeInstanceOf(
      DeliveryRefused,
    );
    // Refused before an import was made.
    expect((await service.list(projectId))[1]?.last?.id).toBe(before);
  });
});
