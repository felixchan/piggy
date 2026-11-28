import { readFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import type { Recording } from "@piggy/core";
import { eachDay } from "@piggy/core";
import {
  CREATE_REQUEST_URL,
  instancesUrl,
  reportsUrl,
  requestsUrl,
  salesReportUrl,
  segmentsUrl,
} from "./apple.ts";
import { RECORDED_APP_ID, RECORDED_REQUEST_ID, RECORDED_VENDOR_NUMBER } from "./recorded.ts";
import { salesReports } from "./sales.ts";

export { RECORDED_APP_ID, RECORDED_REQUEST_ID, RECORDED_VENDOR_NUMBER } from "./recorded.ts";

/**
 * Where the recorded segments sit. Apple's documentation
 * doesn't show a segment's address, so they sit on a reserved test host,
 * never one of Apple's.
 */
export const SEGMENT_HOST = "segments.analytics.test";

interface RecordedInstance {
  id: string;
  granularity: "DAILY" | "WEEKLY";
  processingDate: string;
  /** Each segment's file, in `fixtures/`. */
  segments: readonly string[];
}

interface RecordedReport {
  id: string;
  name: string;
  category: string;
  instances: readonly RecordedInstance[];
}

const daily = (id: string, processingDate: string, ...segments: string[]): RecordedInstance => ({
  id,
  granularity: "DAILY",
  processingDate,
  segments,
});

/**
 * The recorded world, written from Apple's documentation: the reports the
 * importer reads and one it doesn't, their instances and segments. The
 * Discovery report has two daily instances, the later one revising
 * October 27 in two segments (one with its columns reordered), and a weekly
 * instance that is never read; the Downloads report's file has a column
 * Apple's page doesn't name. The Downloads and Installations reports are
 * listed under the names remembered from the api, the second each report
 * accepts, so the replay goes through the list of names.
 */
export const recordedReports: readonly RecordedReport[] = [
  {
    id: "r-discovery-standard",
    name: "App Store Discovery and Engagement Standard",
    category: "APP_STORE_ENGAGEMENT",
    instances: [
      daily("i-discovery-standard-1028", "2026-10-28", "discovery-standard-1028.tsv"),
      daily(
        "i-discovery-standard-1029",
        "2026-10-29",
        "discovery-standard-1029.tsv",
        "discovery-standard-1029-reordered.tsv",
      ),
      {
        id: "i-discovery-standard-week",
        granularity: "WEEKLY",
        processingDate: "2026-10-23",
        segments: [],
      },
    ],
  },
  {
    id: "r-downloads-standard",
    name: "App Downloads Standard",
    category: "COMMERCE",
    instances: [
      daily("i-downloads-standard-1029", "2026-10-29", "downloads-standard-extra-column.tsv"),
    ],
  },
  {
    id: "r-sessions-standard",
    name: "App Sessions Standard",
    category: "APP_USAGE",
    instances: [daily("i-sessions-standard-1029", "2026-10-29", "sessions-standard.tsv")],
  },
  {
    id: "r-installs-standard",
    name: "App Store Installation and Deletion Standard",
    category: "APP_USAGE",
    instances: [daily("i-installs-standard-1029", "2026-10-29", "installs-standard.tsv")],
  },
  {
    id: "r-purchases-standard",
    name: "App Store Purchases Standard",
    category: "COMMERCE",
    instances: [daily("i-purchases-standard-1029", "2026-10-29", "purchases-standard.tsv")],
  },
  {
    id: "r-discovery-detailed",
    name: "App Store Discovery and Engagement Detailed",
    category: "APP_STORE_ENGAGEMENT",
    instances: [daily("i-discovery-detailed-1029", "2026-10-29", "discovery-detailed.tsv")],
  },
  {
    id: "r-downloads-detailed",
    name: "App Downloads Detailed",
    category: "COMMERCE",
    instances: [daily("i-downloads-detailed-1029", "2026-10-29", "downloads-detailed.tsv")],
  },
  { id: "r-crashes", name: "App Crashes", category: "APP_USAGE", instances: [] },
];

/**
 * The Offer Redemption report's recorded days, written from Apple's
 * "Subscription Offer Redemption Report" page: October 27 (MAYA in two
 * territories, a lower-case code, and a one-time code's blank row) and
 * October 28 (its columns reordered, its date written 10/28/2026). Every
 * other day of the week answers 404, as Apple does for a day with no
 * redemption.
 */
export const recordedRedemptionDays: Readonly<Record<string, string>> = {
  "2026-10-27": "offer-redemption-1027.tsv",
  "2026-10-28": "offer-redemption-1028-us-dates.tsv",
};

/** Apple's 404 for a Sales and Trends day it has no report for; its wording is illustrative. */
const noReport = {
  errors: [
    {
      status: "404",
      code: "NOT_FOUND",
      title: "The specified resource does not exist",
      detail: "There were no sales for the date specified.",
    },
  ],
};

/** The Offer Redemption report's day, as the importer asks for it of the recorded account. */
export const redemptionUrl = (day: string) =>
  salesReportUrl(
    RECORDED_VENDOR_NUMBER,
    (salesReports[0] as (typeof salesReports)[number]).filter,
    day,
  );

/** A segment's recorded address. */
export const segmentUrl = (file: string) => `https://${SEGMENT_HOST}/${file}.gz`;

/** A fixture file's text. */
export const fixture = (file: string) =>
  readFile(new URL(`../fixtures/${file}`, import.meta.url), "utf8");

/** A fixture file as Apple sends a segment: gzipped. */
export const gzipped = async (file: string): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(gzipSync(await fixture(file)));

/** A JSON:API list page, as the api answers. */
const listOf = (url: string, data: unknown[]) => ({ data, links: { self: url } });

/** The app's ongoing request, as Apple's "Request Reports" page shows it. */
export const recordedRequest = {
  type: "analyticsReportRequests",
  id: RECORDED_REQUEST_ID,
  attributes: { accessType: "ONGOING", stoppedDueToInactivity: false },
  relationships: {
    reports: {
      links: {
        self: `${CREATE_REQUEST_URL}/${RECORDED_REQUEST_ID}/relationships/reports`,
        related: reportsUrl(RECORDED_REQUEST_ID),
      },
    },
  },
  links: { self: `${CREATE_REQUEST_URL}/${RECORDED_REQUEST_ID}` },
};

/**
 * The importer's recorded replies: the app's requests (one ongoing), the
 * creation of one, the request's reports, each report's instances, each
 * instance's segments, and each segment's gzipped file.
 */
export const recordings = async (): Promise<Recording[]> => {
  const requests = requestsUrl(RECORDED_APP_ID);
  const reports = reportsUrl(RECORDED_REQUEST_ID);
  const lists: Recording[] = [
    { url: requests, body: listOf(requests, [recordedRequest]) },
    {
      url: CREATE_REQUEST_URL,
      status: 201,
      body: { data: recordedRequest, links: { self: CREATE_REQUEST_URL } },
    },
    {
      url: reports,
      body: listOf(
        reports,
        recordedReports.map(({ id, name, category }) => ({
          type: "analyticsReports",
          id,
          attributes: { name, category },
        })),
      ),
    },
    ...recordedReports.map((report) => ({
      url: instancesUrl(report.id),
      body: listOf(
        instancesUrl(report.id),
        report.instances.map(({ id, granularity, processingDate }) => ({
          type: "analyticsReportInstances",
          id,
          attributes: { granularity, processingDate },
        })),
      ),
    })),
    ...recordedReports.flatMap((report) =>
      report.instances.map((instance) => ({
        url: segmentsUrl(instance.id),
        body: listOf(
          segmentsUrl(instance.id),
          instance.segments.map((file) => ({
            type: "analyticsReportSegments",
            id: `s-${file}`,
            attributes: { url: segmentUrl(file) },
          })),
        ),
      })),
    ),
  ];
  const files = recordedReports.flatMap((r) => r.instances.flatMap((i) => i.segments));
  const segments = await Promise.all(
    files.map(
      async (file): Promise<Recording> => ({
        url: segmentUrl(file),
        bytes: await gzipped(file),
        contentType: "application/a-gzip",
      }),
    ),
  );
  const sales = await Promise.all(
    eachDay("2026-10-22", "2026-10-29").map(async (day): Promise<Recording> => {
      const file = recordedRedemptionDays[day];
      return file === undefined
        ? { url: redemptionUrl(day), status: 404, body: noReport }
        : {
            url: redemptionUrl(day),
            bytes: await gzipped(file),
            contentType: "application/a-gzip",
          };
    }),
  );
  return [...lists, ...segments, ...sales];
};
