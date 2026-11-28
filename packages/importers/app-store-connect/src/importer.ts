import { type AppStoreConnectSettings, appStoreConnect } from "@piggy/connector-app-store-connect";
import { defineImporter, eachDay, type ImportWindow, type LedgerRow } from "@piggy/core";
import {
  type AnalyticsApi,
  analyticsApi,
  type ReportRequest,
  type SalesApi,
  salesApi,
  salesReportUrl,
} from "./apple.ts";
import { columnsOf, type FactsByDay, factsOf, latestByDay } from "./facts.ts";
import { findReport, nameOf, type Report, reportedMetrics, reports } from "./reports.ts";
import { type SalesReport, salesMetrics, salesReports } from "./sales.ts";
import { readTable } from "./table.ts";

/** Why the importer waits: the settings don't know the project's name. */
export const NO_APP_ID = "This project has no App Store id yet.";

const appIdOf = (settings: AppStoreConnectSettings): string => {
  if (!settings.appId) throw new Error(NO_APP_ID);
  return settings.appId;
};

/**
 * The app's ongoing request that Apple still serves, if any. The importer
 * keeps no state: each run lists the app's requests. One Apple stopped for
 * inactivity doesn't count: "You need to make a new request to resume
 * getting reports" (Apple's "Downloading Analytics Reports").
 */
const servingRequest = async (
  apple: AnalyticsApi,
  appId: string,
): Promise<ReportRequest | undefined> =>
  (await apple.requests(appId)).find(
    (r) => r.attributes.accessType === "ONGOING" && !r.attributes.stoppedDueToInactivity,
  );

/** What one report gave over the window, and where its files came from. */
interface ReportRead {
  rows: LedgerRow[];
  instances: number;
  segmentHosts: string[];
}

/**
 * One report's facts over the window: every daily instance that can hold a
 * day of it, every segment of each, and for each day the latest instance's
 * rows only.
 */
const readReport = async (
  apple: AnalyticsApi,
  report: Report,
  reportId: string,
  window: ImportWindow,
): Promise<ReportRead> => {
  // An instance holds days before its processing date, so none processed by `from` holds one in the window.
  const instances = (await apple.dailyInstances(reportId)).filter(
    (instance) => instance.attributes.processingDate > window.from,
  );
  const hosts = new Set<string>();
  const read: FactsByDay[] = [];
  for (const instance of instances) {
    const rows = [];
    // "The download URLs are valid for 5 minutes after generating" (Apple's segments page):
    // each instance's segments are listed only when they are about to be downloaded.
    for (const url of await apple.segments(instance.id)) {
      hosts.add(new URL(url).host);
      rows.push(...readTable(await apple.download(url), columnsOf(report), nameOf(report)));
    }
    read.push(factsOf(report, rows));
  }
  const inWindow = [...latestByDay(read)].filter(
    ([day]) => day >= window.from && day <= window.until,
  );
  return {
    rows: inWindow.flatMap(([, facts]) =>
      [...facts.values()].map((fact): LedgerRow => ({ kind: "fact", ...fact })),
    ),
    instances: instances.length,
    segmentHosts: [...hosts],
  };
};

/**
 * One Sales and Trends report over the window, a call a day: each day
 * Apple has a report for, its rows as facts; a day it has none for, none.
 */
const readSales = async (
  apple: SalesApi,
  report: SalesReport,
  vendorNumber: string,
  window: ImportWindow,
): Promise<{ rows: LedgerRow[]; days: number }> => {
  const read: FactsByDay[] = [];
  for (const day of eachDay(window.from, window.until)) {
    const text = await apple.day(salesReportUrl(vendorNumber, report.filter, day));
    if (text !== null)
      read.push(factsOf(report, readTable(text, columnsOf(report), nameOf(report))));
  }
  const inWindow = [...latestByDay(read)].filter(
    ([day]) => day >= window.from && day <= window.until,
  );
  return {
    rows: inWindow.flatMap(([, facts]) =>
      [...facts.values()].map((fact): LedgerRow => ({ kind: "fact", ...fact })),
    ),
    days: read.length,
  };
};

/**
 * App Store Connect's reports, into the ledger's `store.*` facts: from the
 * analytics reports, the store's half of the funnel, by day, country and
 * source type, and the campaign split from the Detailed reports; from
 * Sales and Trends, each creator's code's redemptions, by its vendor
 * number.
 */
export const appStoreConnectImporter = defineImporter(appStoreConnect, {
  title: "App Store Connect",
  metrics: [...reportedMetrics, ...salesMetrics],
  events: [],
  /** Sales reports "Proceeds in USD". */
  currencies: ["USD"],
  ready: (settings) => settings.appId !== undefined || NO_APP_ID,
  async *run(window, ctx) {
    const appId = appIdOf(ctx.settings);
    // Without a vendor number Sales and Trends can't be asked; the creators' check says it waits.
    const { vendorNumber } = ctx.settings;
    if (vendorNumber !== undefined) {
      for (const report of salesReports) {
        const { rows, days } = await readSales(salesApi(ctx), report, vendorNumber, window);
        ctx.log("report read", { report: nameOf(report), days, facts: rows.length });
        yield* rows;
      }
    }
    const apple = analyticsApi(ctx);
    const request = await servingRequest(apple, appId);
    if (!request) {
      // Apple makes nothing until the request exists, and its first day arrives a day or two later.
      const made = await apple.startReports(appId);
      ctx.log("reports requested", { request: made.id });
      return;
    }
    const listed = await apple.reports(request.id);
    if (listed.length === 0) {
      ctx.log("no reports yet", { request: request.id });
      return;
    }
    for (const report of reports) {
      const reportId = findReport(report, listed);
      const { rows, ...read } = await readReport(apple, report, reportId, window);
      ctx.log("report read", { report: nameOf(report), ...read, facts: rows.length });
      yield* rows;
    }
  },
  recordings: async () => (await import("./recordings.ts")).recordings(),
});
