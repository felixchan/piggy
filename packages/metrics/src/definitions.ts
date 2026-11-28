/** One derived number's definition: its label, and the one plain sentence of how it is made. */
export interface Definition {
  title: string;
  sentence: string;
}

/**
 * Every derived number the numbers page shows, and how each is made, in
 * one sentence a reader can check. A number read from RevenueCat's charts,
 * standing in for events the ledger can't see, has a row of its own. Each
 * sentence is worked against its function on a hand-made ledger
 * (`definitions.test.ts`), so a definition that no longer matches its
 * function fails.
 */
export const definitions = {
  "funnel.impressions": {
    title: "Impressions",
    sentence: "The times the app was seen in the App Store on the window's days.",
  },
  "funnel.page_views": {
    title: "Product page views",
    sentence: "The times the app's product page was opened on the window's days.",
  },
  "funnel.downloads": {
    title: "Downloads",
    sentence: "First-time downloads on the window's days; redownloads are not counted.",
  },
  "funnel.trials": {
    title: "Trials started",
    sentence: "The subscribers whose first trial began in the window.",
  },
  "funnel.trials.charts": {
    title: "Trials started",
    sentence: "The new trials RevenueCat's charts counted on the window's days.",
  },
  "funnel.paid": {
    title: "Paid",
    sentence: "The subscribers whose first payment fell in the window.",
  },
  "funnel.paid.charts": {
    title: "Paid",
    sentence:
      "The new paying subscriptions RevenueCat's charts counted on the window's days, resubscriptions and product changes among them.",
  },
  "rate.page_views": {
    title: "Page views per impression",
    sentence: "Product page views divided by impressions.",
  },
  "rate.downloads": {
    title: "Downloads per page view",
    sentence: "First-time downloads divided by product page views.",
  },
  "rate.trials": {
    title: "Trials per download",
    sentence: "Trials started divided by first-time downloads.",
  },
  "rate.paid": {
    title: "Paid per trial",
    sentence: "Paid divided by trials started.",
  },
  "subs.active": {
    title: "Active subscriptions",
    sentence: "The subscribers in a paid period at the window's end.",
  },
  "subs.active.charts": {
    title: "Active subscriptions",
    sentence:
      "The active subscriptions RevenueCat's charts counted on the window's last day they reported.",
  },
  "subs.active_trials": {
    title: "Active trials",
    sentence: "The subscribers in a trial at the window's end.",
  },
  "subs.active_trials.charts": {
    title: "Active trials",
    sentence: "The active trials RevenueCat's charts counted on the last day they reported.",
  },
  "subs.mrr": {
    title: "MRR",
    sentence:
      "Each active subscription's price spread over its plan's months, added up; one with no price is left out.",
  },
  "subs.churn": {
    title: "Churn",
    sentence:
      "Of the subscribers paid a month before the window's end, the share no longer paid at its end.",
  },
  "subs.churn.charts": {
    title: "Churn",
    sentence:
      "Of the subscriptions RevenueCat's charts counted active a month before the window's end, the share that expired from then to its end.",
  },
  "subs.arpu": {
    title: "ARPU",
    sentence: "MRR divided by the active subscriptions that carry a price.",
  },
  "subs.ltv": {
    title: "LTV estimate",
    sentence: "ARPU divided by churn: an estimate, as if this month's churn held for good.",
  },
  "cohort.size": {
    title: "Size",
    sentence:
      "The subscribers whose first trial, or first payment, fell in the cohort's day, week or month.",
  },
  "cohort.conversion": {
    title: "Trial to paid",
    sentence:
      "Of the members who started a trial, the share who paid after it began, whatever the store called that payment.",
  },
  "cohort.subscribed": {
    title: "Subscribed",
    sentence:
      "Of the members who have lived the whole period, counted from each one's own start, the share that paid at some time in it.",
  },
  "cohort.revenue_per_member": {
    title: "Revenue per member",
    sentence:
      "What the members paid to the period's end, less refunds, divided by the members who lived the period.",
  },
  "campaign.downloads_per_view": {
    title: "Downloads per page view",
    sentence: "A campaign's first-time downloads divided by its product page views.",
  },
} as const satisfies Record<string, Definition>;

export type DefinitionKey = keyof typeof definitions;
export const definitionKeys = Object.keys(definitions) as DefinitionKey[];
