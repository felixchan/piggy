import { z } from "zod";

/** What a metric's value is measured in. Money is in the project's currency (`ProjectContext.currency`). */
export const metricUnits = ["count", "money", "ratio", "seconds", "position"] as const;
export type MetricUnit = (typeof metricUnits)[number];

/** The dimensions a fact may be split by. A metric names which of them it carries. */
export const dimensions = [
  "country",
  "sourceType",
  "campaign",
  "page",
  "query",
  "product",
  "platform",
  "offerCode",
] as const;
export const Dimension = z.enum(dimensions);
export type Dimension = (typeof dimensions)[number];

/**
 * How a metric's facts add up, across the dims of one day and across the
 * days of a week, a month or a window:
 * - `sum`: added (downloads, revenue);
 * - `last`: added across dims, then the latest day's value (active subscriptions);
 * - `mean`: added across dims, then the days' average (a day's unique devices);
 * - `weightedBy`: an average weighted by another metric's facts of the same
 *   day and dims (a search position, by its impressions).
 */
export type AddsUp<K extends string = string> = "sum" | "last" | "mean" | { weightedBy: K };

/** One metric: a row. Adding one never touches the arithmetic. */
export interface MetricRow<K extends string = string> {
  title: string;
  unit: MetricUnit;
  addsUp: AddsUp<K>;
  /** The dims its facts may carry; any other is refused. */
  dims: readonly Dimension[];
  /** The zone its source reports days in (IANA). */
  zone: string;
  /** One line the view shows beside it, when the numbers need one. */
  description?: string;
}

/** Each `weightedBy` must name a metric of the same table. */
const defineMetrics = <const T extends { [K in keyof T]: MetricRow<Extract<keyof T, string>> }>(
  table: T,
) => table;

/**
 * Where each source reports its days. Apple's "Data Completeness and
 * Corrections" page (read 2026-10-30) names no zone for the analytics
 * reports' `Date` column, so App Store Connect stays UTC until Apple says.
 */
const zones = {
  appStoreConnect: "UTC",
  /**
   * Sales and Trends, whose daily reports Apple makes available "by 8 a.m.
   * Pacific Time" (its "Sales and Trends reports availability" page): its
   * days are read as Pacific until Apple says otherwise.
   */
  salesAndTrends: "America/Los_Angeles",
  revenueCat: "UTC",
  searchConsole: "America/Los_Angeles",
} as const;

const store = { dims: ["country", "sourceType"], zone: zones.appStoreConnect } as const;
/** The store's campaign split, from Apple's Detailed reports: never the total. */
const campaign = { dims: ["campaign", "country"], zone: zones.appStoreConnect } as const;
const subs = { dims: ["country"], zone: zones.revenueCat } as const;
/** Each creator's code, from Apple's Subscription Offer Redemption report. */
const codes = { dims: ["offerCode", "country"], zone: zones.salesAndTrends } as const;
const web = { dims: ["page", "country"], zone: zones.searchConsole } as const;
/** The web's split by search query, from Search Console: never the total. */
const webQuery = { dims: ["query", "country"], zone: zones.searchConsole } as const;

/** RevenueCat's own counts, from its charts: what they count beyond the ledger's events. */
const charted = {
  trialsNew: "RevenueCat's New trials chart: the trials begun each day.",
  paidNew:
    "RevenueCat's New paying chart, which counts trial conversions, resubscriptions and product changes as new.",
  churn: "From RevenueCat's Churn chart.",
  refunds: "From RevenueCat's Refund rate chart.",
} as const;

/** Apple drops every row of these reports with fewer than five users. */
const thresholded =
  "Apple leaves out any row with fewer than five users, so small numbers are missing.";
const redemptions =
  "From Apple's Subscription Offer Redemption report: each custom code's redemptions. Apple writes a day's report only when something was redeemed.";
const detailed =
  "From Apple's Detailed report, which hides small rows for privacy: it never adds up to the total.";
const rareQueries =
  "Google withholds rare queries for privacy, so the queries never add up to the totals.";

/** The metric registry: every number a source may report for a day. */
export const metrics = defineMetrics({
  "store.impressions": { title: "Impressions", unit: "count", addsUp: "sum", ...store },
  "store.page_views": { title: "Product page views", unit: "count", addsUp: "sum", ...store },
  "store.downloads": { title: "First-time downloads", unit: "count", addsUp: "sum", ...store },
  "store.redownloads": { title: "Redownloads", unit: "count", addsUp: "sum", ...store },
  "store.sessions": {
    title: "Sessions",
    unit: "count",
    addsUp: "sum",
    ...store,
    description: thresholded,
  },
  "store.active_devices": {
    title: "Active devices",
    unit: "count",
    addsUp: "mean",
    ...store,
    description: thresholded,
  },
  "store.deletions": {
    title: "Deletions",
    unit: "count",
    addsUp: "sum",
    ...store,
    description: thresholded,
  },
  "store.proceeds": { title: "Proceeds", unit: "money", addsUp: "sum", ...store },
  "store.campaign_page_views": {
    title: "Product page views by campaign",
    unit: "count",
    addsUp: "sum",
    ...campaign,
    description: detailed,
  },
  "store.campaign_downloads": {
    title: "First-time downloads by campaign",
    unit: "count",
    addsUp: "sum",
    ...campaign,
    description: detailed,
  },
  "store.code_redemptions": {
    title: "Offer code redemptions",
    unit: "count",
    addsUp: "sum",
    ...codes,
    description: redemptions,
  },
  "subs.active": { title: "Active subscriptions", unit: "count", addsUp: "last", ...subs },
  "subs.active_trials": { title: "Active trials", unit: "count", addsUp: "last", ...subs },
  "subs.mrr": { title: "MRR", unit: "money", addsUp: "last", ...subs },
  "subs.revenue": { title: "Revenue", unit: "money", addsUp: "sum", ...subs },
  "subs.trials_new": {
    title: "New trials",
    unit: "count",
    addsUp: "sum",
    ...subs,
    description: charted.trialsNew,
  },
  "subs.paid_new": {
    title: "New paying subscriptions",
    unit: "count",
    addsUp: "sum",
    ...subs,
    description: charted.paidNew,
  },
  "subs.churn_actives": {
    title: "Active subscriptions, as churn counts them",
    unit: "count",
    addsUp: "last",
    ...subs,
    description: charted.churn,
  },
  "subs.churn_expired": {
    title: "Expired subscriptions",
    unit: "count",
    addsUp: "sum",
    ...subs,
    description: charted.churn,
  },
  "subs.transactions": {
    title: "Transactions",
    unit: "count",
    addsUp: "sum",
    ...subs,
    description: charted.refunds,
  },
  "subs.refunds": {
    title: "Refunds",
    unit: "count",
    addsUp: "sum",
    ...subs,
    description: charted.refunds,
  },
  "web.impressions": { title: "Search impressions", unit: "count", addsUp: "sum", ...web },
  "web.clicks": { title: "Search clicks", unit: "count", addsUp: "sum", ...web },
  "web.position": {
    title: "Average position",
    unit: "position",
    addsUp: { weightedBy: "web.impressions" },
    ...web,
  },
  "web.query_impressions": {
    title: "Search impressions by query",
    unit: "count",
    addsUp: "sum",
    ...webQuery,
    description: rareQueries,
  },
  "web.query_clicks": {
    title: "Search clicks by query",
    unit: "count",
    addsUp: "sum",
    ...webQuery,
    description: rareQueries,
  },
  "web.query_position": {
    title: "Average position by query",
    unit: "position",
    addsUp: { weightedBy: "web.query_impressions" },
    ...webQuery,
    description: rareQueries,
  },
});

export type MetricKey = keyof typeof metrics;
export const metricKeys = Object.keys(metrics) as [MetricKey, ...MetricKey[]];
export const MetricKey = z.enum(metricKeys);

export const metricOf = (key: MetricKey): MetricRow<MetricKey> => metrics[key];

/**
 * Where a source reports a total split by a dimension the total doesn't
 * carry, as metrics of their own: the store's page views and downloads by
 * campaign (Apple's Detailed reports), the web's by query (Search Console).
 * A total read in one value of such a dimension reads its split.
 */
export const splits: Partial<Record<Dimension, Partial<Record<MetricKey, MetricKey>>>> = {
  campaign: {
    "store.page_views": "store.campaign_page_views",
    "store.downloads": "store.campaign_downloads",
  },
  query: {
    "web.impressions": "web.query_impressions",
    "web.clicks": "web.query_clicks",
    "web.position": "web.query_position",
  },
};

/**
 * The metric that reports a total in one value of a dimension: the total
 * itself where it carries the dimension, else its split, else none.
 */
export const metricIn = (metric: MetricKey, dim: Dimension): MetricKey | undefined =>
  metricOf(metric).dims.includes(dim) ? metric : splits[dim]?.[metric];
