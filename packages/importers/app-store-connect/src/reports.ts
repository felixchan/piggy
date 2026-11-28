import type { Dimension, MetricKey } from "@piggy/core";

/**
 * One metric a report fills: the rows it counts, and the column it adds up.
 * Every column is named as Apple's documentation names it, never by position.
 */
export interface Rule {
  metric: MetricKey;
  /** The column whose numbers it adds up. */
  count: string;
  /** Only the rows whose column holds this value. Apple's values are not case-sensitive. */
  where?: { column: string; value: string };
}

/**
 * One of Apple's analytics reports: found by its name among the request's
 * reports, and the metrics it fills.
 */
export interface Report {
  /**
   * The names it may be listed under, any of them, without case. Apple's
   * example names one ("App Store Discovery and Engagement Detailed"): the
   * report's page title and its content level as a suffix. Where a name
   * remembered from the api differs from that, both are kept until Apple's
   * own list settles it. The first is the one messages use.
   */
  names: readonly [string, ...string[]];
  /** Its page in Apple's documentation, under `documentation/analytics-reports/`. */
  page: string;
  rules: readonly Rule[];
  /** How its `Date` cells may be written, each read in turn: ISO only unless said. */
  dates?: readonly ((cell: string) => string)[];
}

/**
 * The reports the importer reads, and each metric each fills. The totals come from the Standard reports; the Detailed reports,
 * which alone carry `Campaign` and hide small rows, fill only the two
 * campaign metrics, so a sum by campaign is never taken for a total.
 */
export const reports: readonly Report[] = [
  {
    names: ["App Store Discovery and Engagement Standard"],
    page: "app-store-discovery-and-engagement",
    rules: [
      {
        metric: "store.impressions",
        where: { column: "Event", value: "Impression" },
        count: "Counts",
      },
      {
        metric: "store.page_views",
        where: { column: "Event", value: "Page view" },
        count: "Counts",
      },
    ],
  },
  {
    names: ["App Store Downloads Standard", "App Downloads Standard"],
    page: "app-download",
    rules: [
      {
        metric: "store.downloads",
        where: { column: "Download Type", value: "First-time Download" },
        count: "Counts",
      },
      {
        metric: "store.redownloads",
        where: { column: "Download Type", value: "Redownload" },
        count: "Counts",
      },
    ],
  },
  {
    names: ["App Sessions Standard"],
    page: "app-sessions",
    rules: [
      { metric: "store.sessions", count: "Sessions" },
      { metric: "store.active_devices", count: "Unique Devices" },
    ],
  },
  {
    names: [
      "App Store Installations and Deletions Standard",
      "App Store Installation and Deletion Standard",
    ],
    page: "app-installs",
    rules: [
      {
        metric: "store.deletions",
        where: { column: "Event", value: "Delete" },
        count: "Counts",
      },
    ],
  },
  {
    names: ["App Store Purchases Standard"],
    page: "app-store-purchase",
    rules: [{ metric: "store.proceeds", count: "Proceeds in USD" }],
  },
  {
    names: ["App Store Discovery and Engagement Detailed"],
    page: "app-store-discovery-and-engagement",
    rules: [
      {
        metric: "store.campaign_page_views",
        where: { column: "Event", value: "Page view" },
        count: "Counts",
      },
    ],
  },
  {
    names: ["App Store Downloads Detailed", "App Downloads Detailed"],
    page: "app-download",
    rules: [
      {
        metric: "store.campaign_downloads",
        where: { column: "Download Type", value: "First-time Download" },
        count: "Counts",
      },
    ],
  },
];

/** How a fact's dim is read from a report's row. */
export interface DimColumn {
  column: string;
  /** Apple's value as the dim keeps it. */
  value: (cell: string) => string;
  /**
   * A row with the column empty: still counted with the dim left out
   * (`omit`), or not counted at all (`skip`): a row with no campaign is
   * nobody's campaign.
   */
  absent: "omit" | "skip";
}

/**
 * Where each dim the store's metrics carry is read. The country is the
 * `Territory` lowercased to a storefront code; one not in core's table keeps
 * its code. The device and the OS version are not kept: rows that differ
 * only in them add up.
 */
export const dimColumns: Partial<Record<Dimension, DimColumn>> = {
  country: { column: "Territory", value: (cell) => cell.toLowerCase(), absent: "omit" },
  sourceType: { column: "Source Type", value: (cell) => cell, absent: "omit" },
  campaign: { column: "Campaign", value: (cell) => cell, absent: "skip" },
  /** A creator's custom code, upper-case as their word; blank for a one-time code, which is nobody's. */
  offerCode: { column: "Offer Code", value: (cell) => cell.toUpperCase(), absent: "skip" },
};

/** The name messages call a report by. */
export const nameOf = (report: Report): string => report.names[0];

/** One report as the api lists it for a request. */
export interface Listed {
  id: string;
  name: string;
}

/** The report Apple can't be found to list, under any name it may have. */
export class ReportMissing extends Error {
  override readonly name = "ReportMissing";
}

/**
 * A report's id among those Apple lists for the request, matched on any of
 * its names without case. None matching is `ReportMissing`, naming what was
 * looked for and every name Apple listed, so the fix is one line here.
 */
export const findReport = (report: Report, listed: readonly Listed[]): string => {
  const wanted = new Set(report.names.map((name) => name.toLowerCase()));
  const found = listed.find((one) => wanted.has(one.name.toLowerCase()));
  if (found) return found.id;
  const quoted = (names: readonly string[]) => names.map((name) => `"${name}"`).join(", ");
  throw new ReportMissing(
    `Apple lists no report named ${quoted(report.names)}. It lists: ${quoted(listed.map((one) => one.name))}`,
  );
};

/** The metrics the reports fill: what the importer declares. */
export const reportedMetrics: readonly MetricKey[] = reports.flatMap((report) =>
  report.rules.map((rule) => rule.metric),
);
