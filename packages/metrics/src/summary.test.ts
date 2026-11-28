import {
  type LedgerSource,
  type SubscriberEvent,
  type SubscriberEventType,
  subscriberEventTypes,
} from "@piggy/core";
import { describe, expect, it } from "vitest";
import type { FactLike } from "./series.ts";
import { sightOf } from "./sight.ts";
import { summary } from "./summary.ts";

const at = (iso: string) => new Date(iso.length === 10 ? `${iso}T10:00:00Z` : iso);

/** RevenueCat as its importer declares it: the daily import sees only payments. */
const revenueCat = (imported = true): LedgerSource => ({
  source: "revenuecat",
  title: "RevenueCat",
  metrics: [
    "subs.active",
    "subs.trials_new",
    "subs.paid_new",
    "subs.churn_actives",
    "subs.churn_expired",
  ],
  events: subscriberEventTypes,
  dailyEvents: ["purchased", "renewed"],
  imported,
});
const appStore: LedgerSource = {
  source: "app-store-connect",
  title: "App Store Connect",
  metrics: ["store.impressions", "store.page_views", "store.downloads"],
  events: [],
  dailyEvents: [],
  imported: true,
};

const ev = (
  subscriber: string,
  type: SubscriberEventType,
  when: string,
  extra: { price?: number; expires?: string } = {},
): SubscriberEvent => ({
  source: "revenuecat",
  eventId: `${subscriber}-${type}-${when}`,
  subscriber,
  type,
  product: null,
  period: null,
  price: extra.price ?? null,
  proceeds: null,
  offer: null,
  campaign: null,
  country: null,
  store: null,
  environment: "production",
  occurredAt: at(when),
  expiresAt: extra.expires ? at(extra.expires) : null,
});

const window = { from: "2026-10-26", until: "2026-10-27" };
const asOf = at("2026-10-28T00:00:00Z");

/** Two paid subscribers, as the daily backfill sees them: payments only. */
const payments = [
  ev("a", "purchased", "2026-09-20", { price: 10, expires: "2026-10-20" }),
  ev("a", "renewed", "2026-10-20", { price: 10, expires: "2026-11-20" }),
  ev("b", "purchased", "2026-10-26", { price: 10, expires: "2026-11-26" }),
];

/** What the webhook adds: a trial started and converted, a lapse. */
const webhook = [
  ev("c", "trial_started", "2026-09-25", { expires: "2026-10-02" }),
  ev("c", "trial_converted", "2026-10-02", { price: 10, expires: "2026-11-02" }),
  ev("d", "trial_started", "2026-10-26", { expires: "2026-11-02" }),
  ev("e", "trial_started", "2026-10-27", { expires: "2026-11-03" }),
];

const facts: FactLike[] = [
  { metric: "store.impressions", day: "2026-10-26", dims: {}, value: 900 },
  { metric: "store.page_views", day: "2026-10-26", dims: {}, value: 90 },
  { metric: "store.downloads", day: "2026-10-27", dims: {}, value: 30 },
  { metric: "subs.trials_new", day: "2026-10-26", dims: {}, value: 1 },
  { metric: "subs.trials_new", day: "2026-10-27", dims: {}, value: 1 },
  { metric: "subs.paid_new", day: "2026-10-26", dims: {}, value: 1 },
  // RevenueCat's own count of active subscriptions, which sees the refunds.
  { metric: "subs.active", day: "2026-10-26", dims: {}, value: 4 },
  { metric: "subs.active", day: "2026-10-27", dims: {}, value: 3 },
  // The churn chart: 40 active on the month's first day, 2 expired since.
  { metric: "subs.churn_actives", day: "2026-09-28", dims: {}, value: 40 },
  { metric: "subs.churn_expired", day: "2026-10-03", dims: {}, value: 1 },
  { metric: "subs.churn_expired", day: "2026-10-20", dims: {}, value: 1 },
];

const run = (events: SubscriberEvent[], sources = [revenueCat(), appStore]) =>
  summary({
    facts,
    events,
    sources,
    window,
    asOf,
    cohorts: { grain: "week", from: "trial_started" },
  });

describe("sightOf", () => {
  it("holds a daily type for all time once imported, and a webhook type from its first delivery", () => {
    const sight = sightOf([revenueCat()], [...payments, ...webhook]);
    expect(sight.heldFrom(["purchased"])?.getTime()).toBeLessThan(0);
    expect(sight.heldFrom(["purchased", "trial_started"])).toEqual(at("2026-09-25"));
    expect(sight.holds(["trial_started"], at("2026-10-26"))).toBe(true);
    expect(sight.holds(["trial_started"], at("2026-09-01"))).toBe(false);
    expect(sight.heldFrom(["refunded"])).toEqual(at("2026-09-25"));
  });

  it("holds nothing of a source never imported, and names the webhook a type waits for", () => {
    const never = sightOf([revenueCat(false)], []);
    expect(never.heldFrom(["purchased"])).toBeNull();
    const daily = sightOf([revenueCat()], payments);
    expect(daily.heldFrom(["trial_started"])).toBeNull();
    expect(daily.webhooksFor(["trial_started", "purchased"]).map((s) => s.title)).toEqual([
      "RevenueCat",
    ]);
    expect(daily.webhooksFor(["purchased"])).toEqual([]);
  });
});

describe("the summary, with only what the daily import sees", () => {
  const made = run(payments);

  it("reads the funnel's trials and paid from RevenueCat's charts, and says so", () => {
    expect(made.funnel.map((s) => [s.key, s.count, s.basis, s.source])).toEqual([
      ["impressions", 900, "facts", "app-store-connect"],
      ["page_views", 90, "facts", "app-store-connect"],
      ["downloads", 30, "facts", "app-store-connect"],
      ["trials", 2, "charts", "revenuecat"],
      ["paid", 1, "charts", "revenuecat"],
    ]);
  });

  it("makes churn from the churn chart's counts, with its fraction", () => {
    expect(made.subscriptions.churn).toEqual({
      value: { numerator: 2, denominator: 40, value: 0.05, tooFew: false },
      basis: "charts",
      source: "revenuecat",
      definition: "subs.churn.charts",
    });
    expect(made.subscriptions.ltvEstimate.basis).toBe("charts");
  });

  it("reads the active subscriptions from RevenueCat's charts, which see the refunds the events can't", () => {
    // The window's last day's count, not the two paid periods the payments show.
    expect(made.subscriptions.active).toEqual({
      value: 3,
      basis: "charts",
      source: "revenuecat",
      definition: "subs.active.charts",
    });
  });

  it("counts MRR from the payments, which the daily import sees", () => {
    expect(made.subscriptions.mrr).toMatchObject({ basis: "events" });
    expect(made.subscriptions.mrr.value).toBeCloseTo(20);
  });

  it("says the cohorts need RevenueCat's webhook, and shows nothing else", () => {
    expect(made.cohorts).toEqual({
      grain: "week",
      from: "trial_started",
      held: false,
      waitsFor: [{ source: "revenuecat", title: "RevenueCat" }],
    });
  });
});

describe("the summary, with the webhook delivering", () => {
  const made = run([...payments, ...webhook]);

  it("counts every number from the events", () => {
    expect(made.funnel.map((s) => [s.key, s.count, s.basis])).toEqual([
      ["impressions", 900, "facts"],
      ["page_views", 90, "facts"],
      ["downloads", 30, "facts"],
      ["trials", 2, "events"],
      ["paid", 1, "events"],
    ]);
    expect(made.subscriptions.activeTrials).toMatchObject({ value: 2, basis: "events" });
    // a, b, and c converted: from the events, not the chart's 3 by chance.
    expect(made.subscriptions.active).toMatchObject({
      value: 3,
      basis: "events",
      definition: "subs.active",
    });
    expect(made.subscriptions.churn.basis).toBe("events");
    expect(made.cohorts.held).toBe(true);
  });

  it("reads the charts for a window the webhook didn't yet cover", () => {
    const late = webhook.filter((e) => e.subscriber !== "c");
    const steps = run([...payments, ...late]).funnel;
    // The webhook's first delivery is on the window's first day, after its start.
    expect(steps[3]).toMatchObject({ count: 2, basis: "charts" });
  });
});

describe("the summary of a project never imported", () => {
  it("knows no number: unknown, never 0", () => {
    const made = summary({
      facts: [],
      events: [],
      sources: [revenueCat(false), { ...appStore, imported: false }],
      window,
      asOf,
      cohorts: { grain: "week", from: "trial_started" },
    });
    expect(made.funnel.map((s) => s.count)).toEqual([null, null, null, null, null]);
    const { active, activeTrials, mrr, churn, arpu, ltvEstimate } = made.subscriptions;
    for (const figure of [active, activeTrials, mrr, churn, arpu, ltvEstimate]) {
      expect(figure.value).toBeNull();
    }
    expect(made.cohorts.held).toBe(false);
  });
});
