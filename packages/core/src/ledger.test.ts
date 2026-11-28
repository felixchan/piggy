import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineConnector, passed } from "./connector.ts";
import { addDays, addMonths, daysBetween, eachDay, monthOf, weekOf } from "./day.ts";
import { defineImporter, RowRefused, rowCheck } from "./importer.ts";
import { dimsKey } from "./ledger.ts";
import { metricIn, metricKeys, metrics, splits } from "./metric.ts";

describe("the metric registry", () => {
  it("weighs each weighted metric by a counted metric of the same dims and zone", () => {
    for (const key of metricKeys) {
      const { addsUp, dims, zone } = metrics[key];
      if (typeof addsUp !== "object") continue;
      const weight = metrics[addsUp.weightedBy];
      expect(weight.unit).toBe("count");
      expect(weight.dims).toEqual(dims);
      expect(weight.zone).toBe(zone);
    }
  });

  it("holds the starting set, with active devices by mean and position by impressions", () => {
    expect(metricKeys).toHaveLength(27);
    expect(metrics["store.active_devices"].addsUp).toBe("mean");
    expect(metrics["subs.active"].addsUp).toBe("last");
    expect(metrics["web.position"].addsUp).toEqual({ weightedBy: "web.impressions" });
  });

  it("keeps the store's campaign split apart from its totals, by campaign and country", () => {
    for (const key of ["store.campaign_page_views", "store.campaign_downloads"] as const) {
      expect(metrics[key].dims).toEqual(["campaign", "country"]);
      expect(metrics[key].description).toMatch(/never adds up to the total/);
    }
    for (const key of ["store.sessions", "store.active_devices", "store.deletions"] as const) {
      expect(metrics[key].description).toMatch(/fewer than five users/);
    }
  });

  it("counts each creator's code by code and country, on Sales and Trends' Pacific days", () => {
    expect(metrics["store.code_redemptions"].dims).toEqual(["offerCode", "country"]);
    expect(metrics["store.code_redemptions"].zone).toBe("America/Los_Angeles");
    expect(metrics["store.code_redemptions"].description).toMatch(/Offer Redemption report/);
  });

  it("keeps the web's queries apart from its totals, by query and country, position by impressions", () => {
    for (const key of [
      "web.query_impressions",
      "web.query_clicks",
      "web.query_position",
    ] as const) {
      expect(metrics[key].dims).toEqual(["query", "country"]);
      expect(metrics[key].zone).toBe("America/Los_Angeles");
      expect(metrics[key].description).toMatch(/withholds rare queries/);
    }
    expect(metrics["web.query_position"].addsUp).toEqual({ weightedBy: "web.query_impressions" });
  });

  it("reads a total in one value of a dimension by itself, by its split, or not at all", () => {
    expect(metricIn("store.page_views", "country")).toBe("store.page_views");
    expect(metricIn("store.page_views", "campaign")).toBe("store.campaign_page_views");
    expect(metricIn("store.downloads", "campaign")).toBe("store.campaign_downloads");
    expect(metricIn("web.clicks", "query")).toBe("web.query_clicks");
    expect(metricIn("store.impressions", "campaign")).toBeUndefined();
    expect(metricIn("subs.trials_new", "campaign")).toBeUndefined();
    // Each split carries the dimension it splits by, in the total's unit, rule and zone.
    for (const [dim, table] of Object.entries(splits)) {
      for (const [total, split] of Object.entries(table ?? {})) {
        const [whole, part] = [metrics[total as keyof typeof metrics], metrics[split]];
        expect(part.dims, split).toContain(dim);
        expect([part.unit, part.zone], split).toEqual([whole.unit, whole.zone]);
      }
    }
  });

  it("keeps RevenueCat's charted counts as counts, never a rate", () => {
    const charted = [
      "subs.trials_new",
      "subs.paid_new",
      "subs.churn_actives",
      "subs.churn_expired",
      "subs.transactions",
      "subs.refunds",
    ] as const;
    for (const key of charted) {
      expect(metrics[key].unit).toBe("count");
      expect(metrics[key].description).toMatch(/RevenueCat's/);
    }
    expect(metrics["subs.churn_actives"].addsUp).toBe("last");
  });
});

describe("days", () => {
  it("lists every day of a range, both included", () => {
    expect(eachDay("2026-10-30", "2026-11-02")).toEqual([
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
      "2026-11-02",
    ]);
    expect(eachDay("2026-10-30", "2026-10-29")).toEqual([]);
  });

  it("count and step in whole days, weeks from Monday, months from the first", () => {
    expect(addDays("2026-02-27", 2)).toBe("2026-03-01");
    expect(daysBetween("2026-10-01", "2026-10-30")).toBe(29);
    expect(weekOf("2026-11-01")).toBe("2026-10-26"); // a Sunday, in the week of Monday the 26th
    expect(weekOf("2026-10-26")).toBe("2026-10-26");
    expect(monthOf("2026-10-30")).toBe("2026-10-01");
  });

  it("add months to the same day, or the month's last", () => {
    expect(addMonths(new Date("2026-01-31T09:00:00Z"), 1).toISOString()).toBe(
      "2026-02-28T09:00:00.000Z",
    );
    expect(addMonths(new Date("2026-10-15T00:00:00Z"), 12).toISOString()).toBe(
      "2027-10-15T00:00:00.000Z",
    );
  });
});

describe("dimsKey", () => {
  it("is the same whatever the key order, and differs by value", async () => {
    expect(await dimsKey({ country: "us", sourceType: "search" })).toBe(
      await dimsKey({ sourceType: "search", country: "us" }),
    );
    expect(await dimsKey({ country: "us" })).not.toBe(await dimsKey({ country: "au" }));
  });
});

const fixture = defineConnector({
  kind: "fixture",
  title: "Fixture",
  summary: "",
  settings: z.object({ appId: z.string().optional() }),
  secret: z.object({ key: z.string() }),
  help: [],
  check: async () => passed,
});

const importer = defineImporter(fixture, {
  currencies: ["USD"],
  title: "Fixture",
  metrics: ["store.downloads"],
  events: ["purchased"],
  ready: (settings) => settings.appId !== undefined || "No app id yet",
  async *run() {},
});

describe("defineImporter", () => {
  it("takes its source from the connector, and the last 7 complete days by default", () => {
    expect(importer.source).toBe("fixture");
    expect(importer.window(new Date("2026-10-30T13:00:00Z"))).toEqual({
      from: "2026-10-23",
      until: "2026-10-29",
    });
    expect(importer.ready?.({})).toBe("No app id yet");
    expect(importer.ready?.({ appId: "1" })).toBe(true);
  });
});

describe("rowCheck", () => {
  const check = rowCheck(importer);
  const fact = { kind: "fact", metric: "store.downloads", day: "2026-10-29", value: 3 } as const;

  it("fills a row's defaults", () => {
    expect(check(fact)).toEqual({ ...fact, dims: {} });
    expect(
      check({
        kind: "event",
        eventId: "e1",
        subscriber: "s1",
        type: "purchased",
        environment: "production",
        occurredAt: new Date("2026-10-29T10:00:00Z"),
      }),
    ).toMatchObject({
      product: null,
      price: null,
      proceeds: null,
      expiresAt: null,
      offer: null,
      campaign: null,
    });
  });

  it("keeps a creator's word lower-cased and trimmed, and refuses a blank one", () => {
    const event = {
      kind: "event",
      eventId: "e1",
      subscriber: "s1",
      type: "purchased",
      environment: "production",
      occurredAt: new Date("2026-10-29T10:00:00Z"),
    } as const;
    expect(check({ ...event, campaign: "  Luna " })).toMatchObject({ campaign: "luna" });
    expect(() => check({ ...event, campaign: "  " })).toThrow(RowRefused);
  });

  it("refuses a metric or an event the importer didn't declare", () => {
    expect(() => check({ ...fact, metric: "store.impressions" })).toThrow(
      'fixture did not declare the metric "store.impressions"',
    );
    expect(() =>
      check({
        kind: "event",
        eventId: "e1",
        subscriber: "s1",
        type: "refunded",
        environment: "production",
        occurredAt: new Date(),
      }),
    ).toThrow(RowRefused);
  });

  it("refuses a dim its metric doesn't carry, a metric not in the registry, and a bad day", () => {
    expect(() => check({ ...fact, dims: { query: "uv" } })).toThrow(
      "store.downloads carries no query",
    );
    expect(() => check({ ...fact, metric: "store.nothing" })).toThrow(/isn't one/);
    expect(() => check({ ...fact, day: "29/10/2026" })).toThrow(/isn't one/);
  });
});
