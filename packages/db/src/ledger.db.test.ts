import type { CheckedRow } from "@piggy/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Connection, connect } from "./client.ts";
import * as imports from "./imports.ts";
import * as ledger from "./ledger.ts";
import * as projects from "./projects.ts";
import { freshDatabase } from "./testing.ts";

let connection: Connection;
let projectId: string;

beforeAll(async () => {
  connection = connect(await freshDatabase("ledger"));
  ({ id: projectId } = await projects.create(connection.db, {
    slug: "tidewise",
    name: "Tidewise",
    hue: "amber",
    context: { countries: ["us"], competitors: [], terms: [] },
  }));
});
afterAll(() => connection?.close());

const window = { from: "2026-10-23", until: "2026-10-29" };

const anImport = async () =>
  imports.create(connection.db, { projectId, source: "revenuecat", window, trigger: "manual" });

const downloads = (day: string, value: number, country = "us"): CheckedRow => ({
  kind: "fact",
  metric: "store.downloads",
  day,
  dims: { country },
  value,
});

const purchase = (
  eventId: string,
  price: number,
  more: Partial<Extract<CheckedRow, { kind: "event" }>> = {},
): CheckedRow => ({
  kind: "event",
  eventId,
  subscriber: "anon-1",
  type: "purchased",
  product: "tidewise.monthly",
  period: "normal",
  price,
  proceeds: null,
  country: "us",
  store: "app_store",
  environment: "production",
  occurredAt: new Date("2026-10-28T09:30:00Z"),
  expiresAt: new Date("2026-11-28T09:30:00Z"),
  offer: null,
  campaign: null,
  ...more,
});

const range = { from: "2026-10-01", until: "2026-10-31" };

describe("the ledger", () => {
  it("replaces a day when it is imported again", async () => {
    const first = await anImport();
    const from = { projectId, source: "app-store-connect", importId: first.id };
    expect(
      await ledger.writeBatch(connection.db, from, [
        downloads("2026-10-28", 10),
        downloads("2026-10-28", 3, "au"),
        downloads("2026-10-29", 7),
      ]),
    ).toBe(3);

    const second = await anImport();
    // The source revised the 28th; the same key twice in a batch keeps the last.
    await ledger.writeBatch(connection.db, { ...from, importId: second.id }, [
      downloads("2026-10-28", 11),
      downloads("2026-10-28", 12),
    ]);

    const facts = await ledger.facts(connection.db, projectId, range);
    expect(facts.map((f) => [f.day, f.dims.country, f.value])).toEqual([
      ["2026-10-28", "us", 12],
      ["2026-10-28", "au", 3],
      ["2026-10-29", "us", 7],
    ]);
    const just29 = await ledger.facts(connection.db, projectId, {
      from: "2026-10-29",
      until: "2026-10-29",
      metrics: ["store.downloads"],
    });
    expect(just29).toEqual([
      {
        source: "app-store-connect",
        metric: "store.downloads",
        day: "2026-10-29",
        dims: { country: "us" },
        value: 7,
      },
    ]);
  });

  it("ignores an event whose id it already holds", async () => {
    const first = await anImport();
    const from = { projectId, source: "revenuecat", importId: first.id };
    expect(await ledger.writeBatch(connection.db, from, [purchase("txn:1", 9.99)])).toBe(1);
    const again = await anImport();
    expect(
      await ledger.writeBatch(connection.db, { ...from, importId: again.id }, [
        purchase("txn:1", 0),
        purchase("txn:2", 9.99),
      ]),
    ).toBe(1);

    const events = await ledger.events(connection.db, projectId, {
      until: new Date("2026-10-31T00:00:00Z"),
    });
    expect(events.map((e) => [e.eventId, e.price])).toEqual([
      ["txn:1", 9.99],
      ["txn:2", 9.99],
    ]);
    expect(events[0]).toMatchObject({
      source: "revenuecat",
      subscriber: "anon-1",
      environment: "production",
      expiresAt: new Date("2026-11-28T09:30:00Z"),
    });
  });

  it("fills in, on a later sighting, only the proceeds, offer and campaign it lacked", async () => {
    const first = await anImport();
    const from = { projectId, source: "revenuecat", importId: first.id };
    // The daily import's sighting: proceeds, but no offer and no word.
    await ledger.writeBatch(connection.db, from, [purchase("txn:fill", 9.99, { proceeds: 8.49 })]);

    // The webhook's: another type, price and time, other proceeds, and the offer and the word.
    const later = await anImport();
    const sighting = {
      type: "trial_converted",
      period: "intro",
      proceeds: 7.49,
      occurredAt: new Date("2026-10-28T09:31:00Z"),
      expiresAt: new Date("2026-12-28T09:30:00Z"),
      offer: "partners",
      campaign: "luna",
    } as const;
    const webhook = purchase("txn:fill", 4.99, sighting);
    expect(await ledger.writeBatch(connection.db, { ...from, importId: later.id }, [webhook])).toBe(
      1,
    );
    // A third sighting that adds nothing writes nothing.
    expect(
      await ledger.writeBatch(connection.db, { ...from, importId: later.id }, [
        purchase("txn:fill", 9.99, { offer: "winter-sale", campaign: "sol" }),
      ]),
    ).toBe(0);

    // The same id twice in one batch reads the same way: the first stands, the second fills.
    const once = await anImport();
    expect(
      await ledger.writeBatch(connection.db, { ...from, importId: once.id }, [
        purchase("txn:twice", 9.99, { proceeds: 8.49 }),
        purchase("txn:twice", 4.99, sighting),
      ]),
    ).toBe(1);

    const held = await ledger.events(connection.db, projectId, {
      until: new Date("2026-10-31T00:00:00Z"),
    });
    const [row] = held.filter((e) => e.eventId === "txn:fill");
    const [twice] = held.filter((e) => e.eventId === "txn:twice");
    expect(twice).toEqual({ ...row, eventId: "txn:twice" });
    expect(row).toEqual({
      source: "revenuecat",
      eventId: "txn:fill",
      subscriber: "anon-1",
      // As first written:
      type: "purchased",
      product: "tidewise.monthly",
      period: "normal",
      price: 9.99,
      proceeds: 8.49,
      country: "us",
      store: "app_store",
      environment: "production",
      occurredAt: new Date("2026-10-28T09:30:00Z"),
      expiresAt: new Date("2026-11-28T09:30:00Z"),
      // Filled in by the second:
      offer: "partners",
      campaign: "luna",
    });
  });

  it("keeps each source's latest import, and the window of the last that succeeded", async () => {
    const done = await anImport();
    await imports.succeed(connection.db, done.id, 4);
    const failing = await anImport();
    await imports.start(connection.db, failing.id);
    await imports.fail(connection.db, failing.id, "Error: down", 0);

    const latest = await imports.latestBySource(connection.db, projectId);
    expect(latest.map((i) => [i.source, i.id, i.status])).toEqual([
      ["revenuecat", failing.id, "failed"],
    ]);
    expect(await imports.lastSucceeded(connection.db, projectId, "revenuecat")).toEqual(window);
    expect(await imports.lastSucceeded(connection.db, projectId, "search-console")).toBeUndefined();
  });
});
