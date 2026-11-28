import type { MetricKey } from "@piggy/core";
import { type FactLike, type Ratio, ratio, total } from "@piggy/metrics";

/** The ledger's metrics a link's counts read: the store's campaign split. */
export const linkMetrics = [
  "store.campaign_page_views",
  "store.campaign_downloads",
] as const satisfies readonly MetricKey[];

/** One campaign's numbers over a window. */
export interface LinkCount {
  campaign: string;
  /** Null when the store reported none: Apple shows a number only once it reaches five. */
  pageViews: number | null;
  firstTimeDownloads: number | null;
  /** First-time downloads per page view, when both are known. */
  rate: Ratio | null;
}

/**
 * Each campaign's page views and first-time downloads over the facts given,
 * added up by the metric registry's own rule, and the rate between them.
 */
export const linkCounts = (facts: readonly FactLike[], campaigns: readonly string[]): LinkCount[] =>
  campaigns.map((campaign) => {
    const pageViews = total(facts, "store.campaign_page_views", { campaign });
    const firstTimeDownloads = total(facts, "store.campaign_downloads", { campaign });
    return {
      campaign,
      pageViews,
      firstTimeDownloads,
      rate:
        pageViews === null || firstTimeDownloads === null
          ? null
          : ratio(firstTimeDownloads, pageViews),
    };
  });
