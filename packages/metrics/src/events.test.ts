import type { SubscriberEventType } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { cohorts } from "./cohorts.ts";
import { funnel } from "./funnel.ts";
import { MIN_READABLE, ratio } from "./ratio.ts";
import type { FactLike } from "./series.ts";
import { ltvEstimate, subscriptions } from "./subscriptions.ts";
import { convertedAt, type EventLike } from "./timeline.ts";

const at = (iso: string) => new Date(iso.length === 10 ? `${iso}T10:00:00Z` : iso);

/** One event, in production unless said; `expires` and `price` only where the source gives them. */
const ev = (
  subscriber: string,
  type: SubscriberEventType,
  when: string,
  extra: { price?: number; expires?: string; sandbox?: boolean } = {},
): EventLike => ({
  subscriber,
  type,
  occurredAt: at(when),
  price: extra.price ?? null,
  expiresAt: extra.expires ? at(extra.expires) : null,
  environment: extra.sandbox ? "sandbox" : "production",
});

describe("ratio", () => {
  it(`marks a rate over fewer than ${MIN_READABLE} as too few to read`, () => {
    expect(ratio(3, 29)).toEqual({ numerator: 3, denominator: 29, value: 3 / 29, tooFew: true });
    expect(ratio(3, 30)).toEqual({ numerator: 3, denominator: 30, value: 0.1, tooFew: false });
    expect(ratio(0, 0)).toEqual({ numerator: 0, denominator: 0, value: null, tooFew: true });
  });
});

describe("funnel", () => {
  const window = { from: "2026-10-26", until: "2026-10-27" };
  const facts: FactLike[] = [
    { metric: "store.impressions", day: "2026-10-26", dims: { country: "us" }, value: 600 },
    { metric: "store.impressions", day: "2026-10-27", dims: { country: "us" }, value: 400 },
    { metric: "store.impressions", day: "2026-10-25", dims: { country: "us" }, value: 999 },
    { metric: "store.downloads", day: "2026-10-27", dims: { country: "us" }, value: 50 },
  ];
  const events = [
    ev("a", "trial_started", "2026-10-26"),
    ev("b", "trial_started", "2026-10-26"),
    ev("c", "trial_started", "2026-10-27"),
    // Before the window: neither a trial of it nor, by its first payment, a payer of it.
    ev("d", "trial_started", "2026-10-19"),
    ev("d", "trial_converted", "2026-10-26", { price: 10 }),
    ev("e", "purchased", "2026-10-27", { price: 10 }),
    ev("e", "renewed", "2026-10-27T23:00:00Z", { price: 10 }),
    // Sandbox: kept, not counted.
    ev("s", "trial_started", "2026-10-26", { sandbox: true }),
  ];

  it("shows the step no source reports as unknown, and every rate with its parts", () => {
    const steps = funnel(facts, events, window);
    expect(steps.map((s) => [s.key, s.count])).toEqual([
      ["impressions", 1000],
      ["page_views", null],
      ["downloads", 50],
      ["trials", 3],
      ["paid", 2],
    ]);
    expect(steps[0]?.fromPrevious).toBeNull();
    expect(steps[1]?.fromPrevious).toBeNull();
    expect(steps[2]?.fromPrevious).toBeNull();
    expect(steps[3]?.fromPrevious).toEqual({
      numerator: 3,
      denominator: 50,
      value: 0.06,
      tooFew: false,
    });
    expect(steps[4]?.fromPrevious).toEqual({
      numerator: 2,
      denominator: 3,
      value: 2 / 3,
      tooFew: true,
    });
  });

  it("counts sandbox only when asked", () => {
    expect(funnel(facts, events, window, { includeSandbox: true })[3]?.count).toBe(4);
  });

  it("reads the subscriber steps from the charts when asked, and says so", () => {
    const charted: FactLike[] = [
      ...facts,
      { metric: "subs.trials_new", day: "2026-10-26", dims: {}, value: 4 },
      { metric: "subs.trials_new", day: "2026-10-27", dims: {}, value: 2 },
      { metric: "subs.paid_new", day: "2026-10-27", dims: {}, value: 1 },
    ];
    const steps = funnel(charted, [], window, { subscribers: "charts" });
    expect(steps.map((s) => [s.key, s.count, s.basis])).toEqual([
      ["impressions", 1000, "facts"],
      ["page_views", null, "facts"],
      ["downloads", 50, "facts"],
      ["trials", 6, "charts"],
      ["paid", 1, "charts"],
    ]);
    expect(steps[4]?.fromPrevious).toMatchObject({ numerator: 1, denominator: 6 });
    // No chart facts: unknown, never 0.
    expect(funnel(facts, [], window, { subscribers: "charts" })[3]?.count).toBeNull();
  });
});

describe("cohorts: three weekly cohorts by first trial", () => {
  // Weeks begin Monday 28 September, 5 October and 12 October 2026. Trials last seven days.
  const events = [
    // The week of 28 September.
    ev("a", "trial_started", "2026-09-28", { expires: "2026-10-05" }),
    ev("a", "trial_converted", "2026-10-05", { price: 10, expires: "2026-11-05" }),
    ev("b", "trial_started", "2026-09-29", { expires: "2026-10-06" }),
    ev("b", "trial_cancelled", "2026-09-30"),
    ev("b", "expired", "2026-10-06"),
    ev("c", "trial_started", "2026-09-30", { expires: "2026-10-07" }),
    ev("c", "trial_converted", "2026-10-07", { price: 10, expires: "2026-11-07" }),
    ev("c", "refunded", "2026-10-09", { price: -10 }),
    // The week of 5 October.
    ev("d", "trial_started", "2026-10-05", { expires: "2026-10-12" }),
    ev("d", "trial_converted", "2026-10-12", { price: 10, expires: "2026-11-12" }),
    ev("e", "trial_started", "2026-10-06", { expires: "2026-10-13" }),
    ev("e", "expired", "2026-10-13"),
    // The week of 12 October.
    ev("f", "trial_started", "2026-10-12", { expires: "2026-10-19" }),
    ev("f", "trial_converted", "2026-10-19", { price: 10, expires: "2026-11-19" }),
    ev("g", "trial_started", "2026-10-14", { expires: "2026-10-21" }),
    ev("g", "trial_converted", "2026-10-21", { price: 10, expires: "2026-11-21" }),
    ev("h", "trial_started", "2026-10-13", { sandbox: true }),
  ];
  const asOf = at("2026-10-26T00:00:00Z");
  const table = cohorts(events, { grain: "week", from: "trial_started", asOf });

  it("gives each cohort its size and its trial-to-paid conversion", () => {
    expect(
      table.map((c) => [c.cohort, c.size, c.conversion.numerator, c.conversion.denominator]),
    ).toEqual([
      ["2026-09-28", 3, 2, 3],
      ["2026-10-05", 2, 1, 2],
      ["2026-10-12", 2, 2, 2],
    ]);
  });

  it("counts a free month followed by a plain renewal as converted: the sequence decides, not the name", () => {
    const offerMonth = [
      // An offer code's free month, as RevenueCat sends it: a start that paid nothing, then a renewal.
      ev("m", "trial_started", "2026-09-28", { price: 0, expires: "2026-10-28" }),
      ev("m", "renewed", "2026-10-28", { price: 10, expires: "2026-11-28" }),
      // The daily import's view of a conversion: a purchase.
      ev("n", "trial_started", "2026-09-29", { expires: "2026-10-06" }),
      ev("n", "purchased", "2026-10-06", { price: 10, expires: "2026-11-06" }),
      ev("o", "trial_started", "2026-09-30", { expires: "2026-10-07" }),
      ev("o", "expired", "2026-10-07"),
    ];
    const [week] = cohorts(offerMonth, {
      grain: "week",
      from: "trial_started",
      asOf: at("2026-11-30"),
    });
    expect(week?.conversion).toMatchObject({ numerator: 2, denominator: 3 });
    expect(convertedAt(offerMonth.filter((e) => e.subscriber === "m"))).toEqual(at("2026-10-28"));
    expect(convertedAt(offerMonth.filter((e) => e.subscriber === "o"))).toBeUndefined();
  });

  it("gives, for each period every member has lived, the share subscribed and revenue per member", () => {
    const shape = (c: (typeof table)[number]) =>
      c.periods.map((p) => [
        p.period,
        `${p.subscribed.numerator}/${p.subscribed.denominator}`,
        p.revenuePerMember.numerator,
      ]);
    // Week 0 is the trial; c converts in week 1 and is refunded in it, so is gone by week 2.
    expect(shape(table[0] as (typeof table)[number])).toEqual([
      [0, "0/3", 0],
      [1, "2/3", 10],
      [2, "1/3", 10],
    ]);
    expect(shape(table[1] as (typeof table)[number])).toEqual([
      [0, "0/2", 0],
      [1, "1/2", 10],
    ]);
    expect(shape(table[2] as (typeof table)[number])).toEqual([[0, "0/2", 0]]);
    expect(table[1]?.periods[1]?.revenuePerMember).toMatchObject({ value: 5, tooFew: true });
  });

  it("counts the sandbox member only when asked", () => {
    const all = cohorts(events, {
      grain: "week",
      from: "trial_started",
      asOf,
      includeSandbox: true,
    });
    expect(all[2]?.size).toBe(3);
  });

  it("groups by first payment, by month", () => {
    const paid = cohorts(events, { grain: "month", from: "first_paid", asOf });
    expect(paid.map((c) => [c.cohort, c.size])).toEqual([["2026-10-01", 5]]);
  });
});

describe("subscriptions", () => {
  it("counts MRR with annual plans at a twelfth, trials apart, and an unpriced period aside", () => {
    const events = [
      ev("m1", "purchased", "2026-10-01T00:00:00Z", {
        price: 9.99,
        expires: "2026-11-01T00:00:00Z",
      }),
      ev("m2", "renewed", "2026-10-10", { price: 9.99, expires: "2026-11-10" }),
      ev("y1", "purchased", "2026-03-01", { price: 59.99, expires: "2027-03-01" }),
      ev("y2", "trial_started", "2026-09-13", { expires: "2026-09-20" }),
      ev("y2", "trial_converted", "2026-09-20", { price: 47.99, expires: "2027-09-20" }),
      ev("t1", "trial_started", "2026-10-12", { expires: "2026-10-19" }),
      ev("x", "purchased", "2026-09-01", { price: 9.99, expires: "2026-10-01" }),
      ev("x", "expired", "2026-10-01"),
      ev("u", "purchased", "2026-10-05", { price: 4.99 }),
      ev("sb", "purchased", "2026-10-05", { price: 99, expires: "2026-11-05", sandbox: true }),
    ];
    const now = subscriptions(events, at("2026-10-15T00:00:00Z"));
    expect(now).toMatchObject({ active: 5, activeTrials: 1, unpriced: 1 });
    // 9.99 + 9.99 + 59.99 ÷ 12 + 47.99 ÷ 12.
    expect(now.mrr).toBeCloseTo(28.978333, 5);
    expect(now.arpu.denominator).toBe(4);
    expect(now.arpu.value).toBeCloseTo(28.978333 / 4, 5);
    expect(now.arpu.tooFew).toBe(true);
  });

  it("counts the month's churn: of those paid a month ago, the share no longer paid", () => {
    const events = [
      ev("s1", "renewed", "2026-09-15", { price: 10, expires: "2026-10-15" }),
      ev("s1", "renewed", "2026-10-15", { price: 10, expires: "2026-11-15" }),
      ev("s2", "purchased", "2026-09-10", { price: 10, expires: "2026-10-10" }),
      ev("s2", "cancelled", "2026-09-20"),
      ev("s2", "expired", "2026-10-10"),
      // Refunded before the month began: never in it.
      ev("s3", "purchased", "2026-09-05", { price: 10, expires: "2026-10-05" }),
      ev("s3", "refunded", "2026-09-25", { price: -10 }),
      ev("s4", "purchased", "2026-06-01", { price: 60, expires: "2027-06-01" }),
      // New this month: not in the denominator.
      ev("s5", "purchased", "2026-10-05", { price: 10, expires: "2026-11-05" }),
    ];
    const { churn } = subscriptions(events, at("2026-10-31T00:00:00Z"));
    expect(churn).toEqual({ numerator: 1, denominator: 3, value: 1 / 3, tooFew: true });
  });

  it("estimates lifetime value as ARPU over churn, labelled an estimate", () => {
    const ltv = ltvEstimate({ arpu: ratio(400, 40), churn: ratio(2, 40) });
    expect(ltv).toMatchObject({ kind: "estimate", value: 200, tooFew: false });
    expect(ltvEstimate({ arpu: ratio(400, 40), churn: ratio(0, 40) }).value).toBeNull();
  });
});
