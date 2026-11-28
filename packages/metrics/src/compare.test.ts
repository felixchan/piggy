import {
  type Day,
  eachDay,
  type LedgerSource,
  type MetricKey,
  type SubscriberEvent,
  subscriberEventTypes,
} from "@piggy/core";
import { describe, expect, it } from "vitest";
import {
  CAVEAT,
  type ChangeLike,
  compare,
  compareMetrics,
  type ExperimentLike,
  filtersOf,
  windowsOf,
} from "./compare.ts";
import { newcombe, wilson } from "./interval.ts";
import { ratio } from "./ratio.ts";
import type { FactLike } from "./series.ts";

/**
 * The change: Oct 15. Fourteen days a side and two settling, so before is
 * Oct 1–14, the settle days Oct 15–16, and after Oct 17–30.
 */
const change: ChangeLike = { id: "c1", day: "2026-10-15", kind: "listing", title: "New subtitle" };
const asked: ExperimentLike = { rate: "downloads", days: 14, settle: 2, filter: null, change };

const appStore: LedgerSource = {
  source: "app-store-connect",
  title: "App Store Connect",
  metrics: ["store.impressions", "store.page_views", "store.downloads"],
  events: [],
  dailyEvents: [],
  imported: true,
};
const revenueCat: LedgerSource = {
  source: "revenuecat",
  title: "RevenueCat",
  metrics: ["subs.trials_new", "subs.paid_new"],
  events: subscriberEventTypes,
  dailyEvents: ["purchased", "renewed"],
  imported: true,
};
const context = { sources: [appStore, revenueCat], changes: [change] };

/** Each day from `from` to `until`, the same counts of these metrics. */
const daily = (
  from: Day,
  until: Day,
  counts: Partial<Record<MetricKey, number>>,
  dims: FactLike["dims"] = {},
): FactLike[] =>
  eachDay(from, until).flatMap((day) =>
    Object.entries(counts).map(([metric, value]) => ({
      metric: metric as MetricKey,
      day,
      dims,
      value: value ?? 0,
    })),
  );

const earlier = (counts: Partial<Record<MetricKey, number>>) =>
  daily("2026-10-01", "2026-10-14", counts);
const later = (counts: Partial<Record<MetricKey, number>>, until: Day = "2026-10-30") =>
  daily("2026-10-17", until, counts);

describe("the windows", () => {
  it("are the days before the change, the settle days from its own, and as many after", () => {
    expect(windowsOf(asked)).toEqual({
      before: { from: "2026-10-01", until: "2026-10-14" },
      settle: { from: "2026-10-15", until: "2026-10-16" },
      after: { from: "2026-10-17", until: "2026-10-30" },
    });
    // With none settling, the change's own day is the first after.
    expect(windowsOf({ ...asked, settle: 0 })).toMatchObject({
      settle: null,
      after: { from: "2026-10-15", until: "2026-10-28" },
    });
  });
});

describe("compare, on ledgers made by hand", () => {
  it("says higher for a clear rise: 28 of 140 page views downloaded before, 56 of 140 after", () => {
    const facts = [
      ...earlier({ "store.page_views": 10, "store.downloads": 2 }),
      ...later({ "store.page_views": 10, "store.downloads": 4 }),
    ];
    const result = compare(facts, [], asked, context);
    expect(result.before.rate).toMatchObject({ numerator: 28, denominator: 140 });
    expect(result.after.rate).toMatchObject({ numerator: 56, denominator: 140 });
    // 0.4 − 0.2. Wilson: 56/140 is 0.3226 to 0.4828, 28/140 is 0.1422 to 0.2739, so
    // 0.2 − √(0.0774² + 0.0739²) = 0.0930 and 0.2 + √(0.0828² + 0.0578²) = 0.3010.
    expect(result.difference).toBeCloseTo(0.2, 10);
    expect(result.interval?.low).toBeCloseTo(0.093, 3);
    expect(result.interval?.high).toBeCloseTo(0.301, 3);
    expect([result.verdict, result.reason]).toEqual(["higher", "higher"]);
    expect([result.before.daysWithData, result.after.daysWithData]).toEqual([14, 14]);
    expect(result.caveat).toBe(CAVEAT);
  });

  it("says lower for a clear fall, the same interval turned round", () => {
    const facts = [
      ...earlier({ "store.page_views": 10, "store.downloads": 4 }),
      ...later({ "store.page_views": 10, "store.downloads": 2 }),
    ];
    const result = compare(facts, [], asked, context);
    expect(result.difference).toBeCloseTo(-0.2, 10);
    expect(result.interval?.low).toBeCloseTo(-0.301, 3);
    expect(result.interval?.high).toBeCloseTo(-0.093, 3);
    expect(result.verdict).toBe("lower");
  });

  it("can't tell when the interval crosses zero: 28 of 140 against 32 of 140", () => {
    const facts = [
      ...earlier({ "store.page_views": 10, "store.downloads": 2 }),
      ...daily("2026-10-17", "2026-10-30", { "store.page_views": 10, "store.downloads": 2 }),
      // Four more downloads after, spread over four days.
      ...daily("2026-10-17", "2026-10-20", { "store.downloads": 1 }, { country: "us" }),
    ];
    const result = compare(facts, [], asked, context);
    expect(result.after.rate).toMatchObject({ numerator: 32, denominator: 140 });
    // 32/140 − 28/140 = 0.0286, from −0.0677 to 0.1243.
    expect(result.interval?.low).toBeCloseTo(-0.0677, 3);
    expect(result.interval?.high).toBeCloseTo(0.1243, 3);
    expect([result.verdict, result.reason]).toEqual(["can't tell yet", "crosses zero"]);
  });

  it("can't tell when a side is under 30, however far apart the rates", () => {
    const facts = [
      ...earlier({ "store.page_views": 2, "store.downloads": 0 }),
      ...later({ "store.page_views": 10, "store.downloads": 9 }),
    ];
    const result = compare(facts, [], asked, context);
    expect(result.before.rate).toMatchObject({ numerator: 0, denominator: 28, tooFew: true });
    expect(result.interval?.low).toBeGreaterThan(0);
    expect([result.verdict, result.reason]).toEqual(["can't tell yet", "too few"]);
  });

  it("can't tell while the after window fills, and says how many of its days have data", () => {
    const facts = [
      ...earlier({ "store.page_views": 10, "store.downloads": 2 }),
      // Data through Oct 25 only: 9 of the 14 days.
      ...later({ "store.page_views": 20, "store.downloads": 10 }, "2026-10-25"),
    ];
    const result = compare(facts, [], asked, context);
    expect(result.after).toMatchObject({ days: 14, daysWithData: 9 });
    expect(result.interval?.low).toBeGreaterThan(0);
    expect([result.verdict, result.reason]).toEqual(["can't tell yet", "filling"]);
  });

  it("names another change inside its days, and which part it falls in", () => {
    const changes: ChangeLike[] = [
      change,
      { id: "c0", day: "2026-09-30", kind: "post", title: "Before the window" },
      { id: "c2", day: "2026-10-16", kind: "price", title: "Annual plan $34.99" },
      { id: "c3", day: "2026-10-05", kind: "release", title: "Version 2.1" },
      { id: "c4", day: "2026-10-31", kind: "campaign", title: "After the window" },
    ];
    const facts = [
      ...earlier({ "store.page_views": 10, "store.downloads": 2 }),
      ...later({ "store.page_views": 10, "store.downloads": 4 }),
    ];
    const result = compare(facts, [], asked, { ...context, changes });
    expect(result.others).toEqual([
      { id: "c3", day: "2026-10-05", kind: "release", title: "Version 2.1", during: "before" },
      { id: "c2", day: "2026-10-16", kind: "price", title: "Annual plan $34.99", during: "settle" },
    ]);
  });

  it("leaves the settle days out: a spike on them moves neither side", () => {
    const facts = [
      ...earlier({ "store.page_views": 10, "store.downloads": 2 }),
      ...daily("2026-10-15", "2026-10-16", { "store.page_views": 1000, "store.downloads": 900 }),
      ...later({ "store.page_views": 10, "store.downloads": 4 }),
    ];
    const result = compare(facts, [], asked, context);
    expect(result.settle).toEqual({ from: "2026-10-15", until: "2026-10-16" });
    expect(result.before.rate).toMatchObject({ numerator: 28, denominator: 140 });
    expect(result.after.rate).toMatchObject({ numerator: 56, denominator: 140 });
    // With none settling, the spike is the first two days after.
    const unsettled = compare(facts, [], { ...asked, settle: 0 }, context);
    expect(unsettled.after.rate).toMatchObject({ numerator: 1848, denominator: 2120 });
  });
});

describe("a rate read in one value", () => {
  it("reads a campaign's own page views and downloads, from the store's campaign split", () => {
    const sydney = { campaign: "city-sydney", country: "au" };
    const facts = [
      ...earlier({ "store.page_views": 100, "store.downloads": 30 }),
      ...later({ "store.page_views": 100, "store.downloads": 30 }),
      ...daily(
        "2026-10-01",
        "2026-10-14",
        { "store.campaign_page_views": 5, "store.campaign_downloads": 1 },
        sydney,
      ),
      ...daily(
        "2026-10-17",
        "2026-10-30",
        { "store.campaign_page_views": 5, "store.campaign_downloads": 3 },
        sydney,
      ),
    ];
    const result = compare(
      facts,
      [],
      { ...asked, filter: { dim: "campaign", value: "city-sydney" } },
      context,
    );
    expect(result.before.rate).toMatchObject({ numerator: 14, denominator: 70 });
    expect(result.after.rate).toMatchObject({ numerator: 42, denominator: 70 });
    expect(result.verdict).toBe("higher");
  });

  it("is offered only in the dimensions both its steps are reported by", () => {
    expect(filtersOf("page_views")).toEqual(["country", "sourceType"]);
    expect(filtersOf("downloads")).toEqual(["country", "sourceType", "campaign"]);
    expect(filtersOf("trials")).toEqual(["country"]);
    expect(filtersOf("paid")).toEqual(["country"]);
    expect(compareMetrics).toContain("store.campaign_downloads");
  });

  it("knows nothing in a dimension it can't be read by: unknown, never 0", () => {
    const facts = [
      ...earlier({ "store.impressions": 1000, "store.page_views": 100 }),
      ...later({ "store.impressions": 1000, "store.page_views": 100 }),
    ];
    const result = compare(
      facts,
      [],
      { ...asked, rate: "page_views", filter: { dim: "campaign", value: "city-sydney" } },
      context,
    );
    expect([result.before.rate, result.after.rate, result.interval]).toEqual([null, null, null]);
    expect([result.verdict, result.reason]).toEqual(["can't tell yet", "unknown"]);
  });
});

describe("a subscriber rate", () => {
  const at = (day: Day, hour = 10) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
  const trial = (subscriber: string, day: Day, country = "US"): SubscriberEvent => ({
    source: "revenuecat",
    eventId: `${subscriber}-trial`,
    subscriber,
    type: "trial_started",
    product: null,
    period: "trial",
    price: null,
    proceeds: null,
    country,
    store: null,
    offer: null,
    campaign: null,
    environment: "production",
    occurredAt: at(day),
    expiresAt: null,
  });
  const downloads = [
    ...earlier({ "store.downloads": 10, "subs.trials_new": 1 }),
    ...later({ "store.downloads": 10, "subs.trials_new": 3 }),
  ];
  const trials = { ...asked, rate: "trials" as const };

  it("reads RevenueCat's charts on both sides while the ledger can't see a trial begin", () => {
    const result = compare(downloads, [], trials, context);
    expect(result.basis).toBe("charts");
    expect(result.before.rate).toMatchObject({ numerator: 14, denominator: 140 });
    expect(result.after.rate).toMatchObject({ numerator: 42, denominator: 140 });
  });

  it("counts the events on both sides once the webhook delivers from before the first day, by their country", () => {
    const events = [
      // The webhook's first delivery, before the window.
      trial("s0", "2026-09-20"),
      ...eachDay("2026-10-01", "2026-10-14").map((day) => trial(`b-${day}`, day)),
      ...eachDay("2026-10-17", "2026-10-30").flatMap((day) => [
        trial(`a-${day}`, day),
        trial(`a2-${day}`, day, "AU"),
      ]),
    ];
    const all = compare(downloads, events, trials, context);
    expect(all.basis).toBe("events");
    expect(all.before.rate).toMatchObject({ numerator: 14, denominator: 140 });
    expect(all.after.rate).toMatchObject({ numerator: 28, denominator: 140 });
    const us = compare(
      [
        ...daily("2026-10-01", "2026-10-14", { "store.downloads": 10 }, { country: "us" }),
        ...daily("2026-10-17", "2026-10-30", { "store.downloads": 10 }, { country: "us" }),
        ...daily("2026-10-01", "2026-10-30", { "subs.trials_new": 1 }, { country: "US" }),
      ],
      events,
      { ...trials, filter: { dim: "country", value: "us" } },
      context,
    );
    // Australia's trials are left out; the store's lowercase country and RevenueCat's uppercase meet.
    expect(us.after.rate).toMatchObject({ numerator: 14, denominator: 140 });
    expect(us.after.daysWithData).toBe(14);
  });
});

describe("the interval for a difference of two proportions", () => {
  it("is Wilson's for one proportion: 28 of 140 runs from 0.142 to 0.274", () => {
    const interval = wilson(ratio(28, 140));
    expect(interval?.low).toBeCloseTo(0.1422, 3);
    expect(interval?.high).toBeCloseTo(0.2739, 3);
    expect(wilson(ratio(0, 0))).toBeNull();
  });

  // Newcombe, R. G. (1998), "Interval estimation for the difference between independent
  // proportions: comparison of eleven methods", Statistics in Medicine 17: 873–890,
  // Table II, method 10 (score method, no continuity correction), the worked examples.
  it.each([
    { a: [56, 70], b: [48, 80], low: 0.0524, high: 0.3339 },
    { a: [9, 10], b: [3, 10], low: 0.1705, high: 0.809 },
    { a: [5, 56], b: [0, 29], low: -0.0381, high: 0.1926 },
  ])(
    "matches Newcombe's Table II for $a.0/$a.1 − $b.0/$b.1, to three decimals",
    ({ a, b, low, high }) => {
      const interval = newcombe(ratio(a[0] ?? 0, a[1] ?? 0), ratio(b[0] ?? 0, b[1] ?? 0));
      expect(interval?.low).toBeCloseTo(low, 3);
      expect(interval?.high).toBeCloseTo(high, 3);
    },
  );
});
