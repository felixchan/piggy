import {
  type LedgerSource,
  type MetricKey,
  type SubscriberEvent,
  type SubscriberEventType,
  subscriberEventTypes,
} from "@piggy/core";
import { describe, expect, it } from "vitest";
import { cohorts } from "./cohorts.ts";
import { type DefinitionKey, definitionKeys, definitions } from "./definitions.ts";
import { funnel } from "./funnel.ts";
import type { FactLike } from "./series.ts";
import { ltvEstimate, subscriptions } from "./subscriptions.ts";
import { campaigns, summary } from "./summary.ts";

// Each definition's sentence, worked on a ledger made by hand for it, against its function.

const window = { from: "2026-10-26", until: "2026-10-27" };
const asOf = new Date("2026-10-28T00:00:00Z");
const at = (iso: string) => new Date(iso.length === 10 ? `${iso}T10:00:00Z` : iso);

const fact = (metric: MetricKey, day: string, value: number): FactLike => ({
  metric,
  day,
  dims: {},
  value,
});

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

const stepCount = (facts: FactLike[], events: SubscriberEvent[], key: string, charts = false) =>
  funnel(facts, events, window, { subscribers: charts ? "charts" : "events" }).find(
    (step) => step.key === key,
  );

/** RevenueCat with only its daily import, so a number needing more reads its charts. */
const dailyOnly: LedgerSource = {
  source: "revenuecat",
  title: "RevenueCat",
  metrics: ["subs.active_trials", "subs.churn_actives", "subs.churn_expired"],
  events: subscriberEventTypes,
  dailyEvents: ["purchased", "renewed"],
  imported: true,
};
const charted = (facts: FactLike[]) =>
  summary({
    facts,
    events: [],
    sources: [dailyOnly],
    window,
    asOf,
    cohorts: { grain: "week", from: "trial_started" },
  }).subscriptions;

const rateOf = (key: string, facts: FactLike[], events: SubscriberEvent[] = []) =>
  stepCount(facts, events, key)?.fromPrevious;

/** Two monthly subscribers paid a month before the end; one lapsed, one annual priced at a twelfth. */
const book = [
  ev("a", "purchased", "2026-09-20", { price: 10, expires: "2026-10-20" }),
  ev("a", "renewed", "2026-10-20", { price: 10, expires: "2026-11-20" }),
  ev("b", "purchased", "2026-09-22", { price: 10, expires: "2026-10-22" }),
  ev("b", "expired", "2026-10-22"),
  ev("c", "purchased", "2026-10-10", { price: 120, expires: "2027-10-10" }),
  ev("u", "purchased", "2026-10-11"),
];

const trialCohort = [
  ev("p", "trial_started", "2026-10-05", { expires: "2026-10-12" }),
  ev("p", "trial_converted", "2026-10-12", { price: 10, expires: "2026-11-12" }),
  ev("q", "trial_started", "2026-10-06", { expires: "2026-10-13" }),
  ev("q", "expired", "2026-10-13"),
  ev("r", "trial_started", "2026-10-07", { expires: "2026-10-14" }),
  ev("r", "trial_converted", "2026-10-14", { price: 10, expires: "2026-11-14" }),
  ev("r", "refunded", "2026-10-16", { price: -10 }),
];
const weekly = () =>
  cohorts(trialCohort, { grain: "week", from: "trial_started", asOf: at("2026-10-27") });

const checks: Record<DefinitionKey, () => void> = {
  "funnel.impressions": () => {
    const facts = [
      fact("store.impressions", "2026-10-26", 600),
      fact("store.impressions", "2026-10-27", 400),
      fact("store.impressions", "2026-10-25", 999),
    ];
    expect(stepCount(facts, [], "impressions")?.count).toBe(1000);
  },
  "funnel.page_views": () => {
    const facts = [
      fact("store.page_views", "2026-10-27", 70),
      fact("store.page_views", "2026-10-28", 5),
    ];
    expect(stepCount(facts, [], "page_views")?.count).toBe(70);
  },
  "funnel.downloads": () => {
    const facts = [
      fact("store.downloads", "2026-10-26", 50),
      fact("store.redownloads", "2026-10-26", 20),
    ];
    expect(stepCount(facts, [], "downloads")?.count).toBe(50);
  },
  "funnel.trials": () => {
    const events = [
      ev("a", "trial_started", "2026-10-26"),
      // A first trial before the window: not this window's, though it tried again in it.
      ev("b", "trial_started", "2026-09-01"),
      ev("b", "trial_started", "2026-10-27"),
    ];
    expect(stepCount([], events, "trials")?.count).toBe(1);
  },
  "funnel.trials.charts": () => {
    const facts = [
      fact("subs.trials_new", "2026-10-26", 3),
      fact("subs.trials_new", "2026-10-27", 2),
      fact("subs.trials_new", "2026-10-25", 9),
    ];
    expect(stepCount(facts, [], "trials", true)).toMatchObject({ count: 5, basis: "charts" });
  },
  "funnel.paid": () => {
    const events = [
      ev("a", "purchased", "2026-10-26", { price: 10 }),
      // Its first payment came before the window.
      ev("b", "purchased", "2026-09-27", { price: 10 }),
      ev("b", "renewed", "2026-10-27", { price: 10 }),
    ];
    expect(stepCount([], events, "paid")?.count).toBe(1);
  },
  "funnel.paid.charts": () => {
    const facts = [fact("subs.paid_new", "2026-10-26", 2), fact("subs.paid_new", "2026-10-27", 1)];
    expect(stepCount(facts, [], "paid", true)).toMatchObject({ count: 3, basis: "charts" });
  },
  "rate.page_views": () => {
    const facts = [
      fact("store.impressions", "2026-10-26", 600),
      fact("store.page_views", "2026-10-26", 30),
    ];
    expect(rateOf("page_views", facts)).toMatchObject({ numerator: 30, denominator: 600 });
  },
  "rate.downloads": () => {
    const facts = [
      fact("store.page_views", "2026-10-26", 40),
      fact("store.downloads", "2026-10-26", 10),
    ];
    expect(rateOf("downloads", facts)).toMatchObject({ numerator: 10, denominator: 40 });
  },
  "rate.trials": () => {
    const facts = [fact("store.downloads", "2026-10-26", 10)];
    const events = [ev("a", "trial_started", "2026-10-26"), ev("b", "trial_started", "2026-10-27")];
    expect(rateOf("trials", facts, events)).toMatchObject({ numerator: 2, denominator: 10 });
  },
  "rate.paid": () => {
    const events = [
      ev("a", "trial_started", "2026-10-26"),
      ev("b", "trial_started", "2026-10-26"),
      ev("a", "purchased", "2026-10-27", { price: 10 }),
    ];
    expect(rateOf("paid", [], events)).toMatchObject({ numerator: 1, denominator: 2 });
  },
  "subs.active": () => {
    // a renewed and c's year run on; b lapsed; u is paid but unpriced, still active.
    expect(subscriptions(book, asOf).active).toBe(3);
  },
  "subs.active.charts": () => {
    const facts = [
      fact("subs.active", "2026-10-26", 12),
      fact("subs.active", "2026-10-27", 11),
      // Past the window's end: not its count.
      fact("subs.active", "2026-10-28", 99),
    ];
    expect(charted(facts).active).toMatchObject({
      value: 11,
      basis: "charts",
      definition: "subs.active.charts",
    });
  },
  "subs.active_trials": () => {
    const events = [
      ev("a", "trial_started", "2026-10-25", { expires: "2026-11-01" }),
      ev("b", "trial_started", "2026-10-10", { expires: "2026-10-17" }),
    ];
    expect(subscriptions(events, asOf).activeTrials).toBe(1);
  },
  "subs.active_trials.charts": () => {
    const facts = [
      fact("subs.active_trials", "2026-10-25", 5),
      fact("subs.active_trials", "2026-10-26", 7),
    ];
    expect(charted(facts).activeTrials).toMatchObject({
      value: 7,
      basis: "charts",
      definition: "subs.active_trials.charts",
    });
  },
  "subs.mrr": () => {
    // a's month (10) and c's year (120 / 12); u carries no price, so is left out.
    const now = subscriptions(book, asOf);
    expect(now.mrr).toBeCloseTo(20);
    expect(now.unpriced).toBe(1);
  },
  "subs.churn": () => {
    // Paid on 28 September: a and b. At the end, b is no longer paid.
    expect(subscriptions(book, asOf).churn).toMatchObject({ numerator: 1, denominator: 2 });
  },
  "subs.churn.charts": () => {
    const facts = [
      fact("subs.churn_actives", "2026-09-28", 40),
      fact("subs.churn_actives", "2026-10-27", 39),
      fact("subs.churn_expired", "2026-09-20", 5),
      fact("subs.churn_expired", "2026-10-03", 1),
      fact("subs.churn_expired", "2026-10-27", 1),
    ];
    expect(charted(facts).churn).toMatchObject({
      value: { numerator: 2, denominator: 40 },
      basis: "charts",
      definition: "subs.churn.charts",
    });
  },
  "subs.arpu": () => {
    // MRR 20 over the two priced active subscriptions, a and c.
    expect(subscriptions(book, asOf).arpu).toMatchObject({ numerator: 20, denominator: 2 });
  },
  "subs.ltv": () => {
    const now = subscriptions(book, asOf);
    // ARPU 10 over churn 1/2.
    expect(ltvEstimate(now)).toMatchObject({ kind: "estimate", value: 20 });
  },
  "cohort.size": () => {
    expect(weekly().map((c) => [c.cohort, c.size])).toEqual([["2026-10-05", 3]]);
  },
  "cohort.conversion": () => {
    const events = [
      // An offer code's free month, then a plain renewal with no conversion flag: converted.
      ev("o", "trial_started", "2026-10-05", { price: 0, expires: "2026-11-05" }),
      ev("o", "renewed", "2026-11-05", { price: 10, expires: "2026-12-05" }),
      ev("p", "trial_started", "2026-10-06", { expires: "2026-10-13" }),
      ev("p", "trial_converted", "2026-10-13", { price: 10, expires: "2026-11-13" }),
      // Paid once, long before the trial, never after it: not converted.
      ev("q", "purchased", "2026-01-07", { price: 10, expires: "2026-02-07" }),
      ev("q", "trial_started", "2026-10-07", { expires: "2026-10-14" }),
      ev("q", "expired", "2026-10-14"),
    ];
    const [cohort] = cohorts(events, {
      grain: "week",
      from: "trial_started",
      asOf: at("2026-12-10"),
    });
    expect(cohort?.conversion).toMatchObject({ numerator: 2, denominator: 3 });
  },
  "cohort.subscribed": () => {
    // Period 1 begins at each one's own trial's end: p and r paid in it, q did not.
    const [cohort] = weekly();
    expect(cohort?.periods[1]?.subscribed).toMatchObject({ numerator: 2, denominator: 3 });
  },
  "cohort.revenue_per_member": () => {
    // Paid 10 + 10, less r's refund of 10, over three members.
    const [cohort] = weekly();
    expect(cohort?.periods[1]?.revenuePerMember).toMatchObject({
      numerator: 10,
      denominator: 3,
    });
  },
  "campaign.downloads_per_view": () => {
    const facts = [
      { ...fact("store.campaign_page_views", "2026-10-26", 40), dims: { campaign: "spring" } },
      { ...fact("store.campaign_downloads", "2026-10-26", 6), dims: { campaign: "spring" } },
      { ...fact("store.campaign_downloads", "2026-10-25", 9), dims: { campaign: "spring" } },
    ];
    expect(campaigns(facts, window)).toEqual([
      {
        campaign: "spring",
        pageViews: 40,
        downloads: 6,
        downloadsPerView: { numerator: 6, denominator: 40, value: 0.15, tooFew: false },
      },
    ]);
  },
};

describe("each definition, worked against its function", () => {
  for (const key of definitionKeys) {
    it(`${key}: ${definitions[key].sentence}`, () => checks[key]());
  }
});
