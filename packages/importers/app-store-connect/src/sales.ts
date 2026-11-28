import type { MetricKey } from "@piggy/core";
import type { SalesFilter } from "./apple.ts";
import { isoDate, usDate } from "./facts.ts";
import type { Report } from "./reports.ts";

/** One of Apple's Sales and Trends reports: its filter, and the metrics it fills. */
export interface SalesReport extends Report {
  /** Its page in App Store Connect Help, under `reference/reporting/`. */
  page: string;
  filter: SalesFilter;
}

/**
 * **The Sales and Trends reports the importer reads**: the
 * Subscription Offer Redemption report, Version 1_0, whose columns are
 * Date, App Name, App Apple ID, Subscription Name, Subscription Apple ID,
 * Offer Reference Name, Offer Code (the custom code; blank for a one-time
 * code), Territory and Redemptions (Apple's "Subscription Offer Redemption
 * Report" page). It counts each creator's code: what the check holds
 * Piggy's attribution to.
 */
export const salesReports: readonly SalesReport[] = [
  {
    names: ["Subscription Offer Redemption"],
    page: "subscription-offer-redemption-report",
    filter: {
      reportType: "SUBSCRIPTION_OFFER_CODE_REDEMPTION",
      reportSubType: "SUMMARY",
      frequency: "DAILY",
      version: "1_0",
    },
    rules: [{ metric: "store.code_redemptions", count: "Redemptions" }],
    // Apple's page types the column only as Date: both ways Apple writes one read.
    dates: [isoDate, usDate],
  },
];

/** The metrics the Sales and Trends reports fill. */
export const salesMetrics: readonly MetricKey[] = salesReports.flatMap((report) =>
  report.rules.map((rule) => rule.metric),
);
