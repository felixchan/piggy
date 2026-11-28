import { generateKeyPairSync } from "node:crypto";
import { AppStoreConnectSecret, AppStoreConnectSettings } from "@piggy/connector-app-store-connect";
import type { LedgerRow, Recording } from "@piggy/core";
import { replayFetch } from "@piggy/fetch";
import { describe, expect, it } from "vitest";
import {
  AppStoreConnectRefused,
  CREATE_REQUEST_URL,
  REFUSED_TO_START,
  ReportsRefused,
  requestsUrl,
  segmentsUrl,
} from "./apple.ts";
import { appStoreConnectImporter, NO_APP_ID } from "./importer.ts";
import {
  gzipped,
  RECORDED_APP_ID,
  RECORDED_REQUEST_ID,
  RECORDED_VENDOR_NUMBER,
  recordedRequest,
  recordings,
  redemptionUrl,
  SEGMENT_HOST,
  segmentUrl,
} from "./recordings.ts";
import { ReportMissing } from "./reports.ts";
import { ReportUnreadable } from "./table.ts";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const secret = AppStoreConnectSecret.parse({
  privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
});
const settings = AppStoreConnectSettings.parse({
  issuerId: "57246542-96fe-1a63-e053-0824d011072a",
  keyId: "2X9R4HXF34",
  appId: RECORDED_APP_ID,
});

const window = { from: "2026-10-22", until: "2026-10-28" };

/** The recorded world, with some replies replaced; every request kept, as `METHOD url`. */
const world = async (replaced: Recording[] = []) => {
  const replacing = new Set(replaced.map((r) => r.url));
  const replay = replayFetch([
    ...(await recordings()).filter((r) => !replacing.has(r.url)),
    ...replaced,
  ]);
  const asked: string[] = [];
  const authorized: boolean[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    asked.push(`${request.method} ${request.url}`);
    authorized.push(request.headers.has("authorization"));
    return replay(request.url, init);
  };
  return { fetch, asked, authorized };
};

const run = async (fetch: typeof globalThis.fetch, over = window, opened = settings) => {
  const rows: LedgerRow[] = [];
  const logged: unknown[] = [];
  const ctx = {
    settings: opened,
    secret,
    fetch,
    signal: new AbortController().signal,
    log: (message: string, data?: Record<string, unknown>) => logged.push({ message, ...data }),
  };
  for await (const row of appStoreConnectImporter.run(over, ctx)) rows.push(row);
  return { rows, logged };
};

const line = (row: LedgerRow) =>
  row.kind === "fact" ? `${row.day} ${row.metric} ${JSON.stringify(row.dims)} ${row.value}` : "";

/** Every fact the recorded world holds for October 22–28, worked out by hand from the fixtures. */
const expected = [
  '2026-10-26 store.impressions {"country":"us","sourceType":"App Store search"} 150',
  '2026-10-26 store.page_views {"country":"us","sourceType":"App Store search"} 40',
  '2026-10-27 store.impressions {"country":"au","sourceType":"App Store browse"} 55',
  '2026-10-28 store.impressions {"country":"us","sourceType":"App Store search"} 90',
  '2026-10-28 store.page_views {"country":"br","sourceType":"Web referrer"} 7',
  '2026-10-28 store.page_views {"country":"us","sourceType":"App Store search"} 10',
  '2026-10-27 store.downloads {"country":"us","sourceType":"App Store search"} 20',
  '2026-10-27 store.redownloads {"country":"us","sourceType":"App Store search"} 3',
  '2026-10-28 store.downloads {"country":"gb","sourceType":"Web referrer"} 4',
  '2026-10-27 store.sessions {"country":"us","sourceType":"App Store search"} 75',
  '2026-10-27 store.active_devices {"country":"us","sourceType":"App Store search"} 25',
  '2026-10-28 store.sessions {"country":"au","sourceType":"App Store browse"} 25',
  '2026-10-28 store.active_devices {"country":"au","sourceType":"App Store browse"} 9',
  '2026-10-27 store.deletions {"country":"us","sourceType":"App Store search"} 6',
  '2026-10-28 store.deletions {"country":"au","sourceType":"App Store browse"} 5',
  '2026-10-27 store.proceeds {"country":"us","sourceType":"App Store search"} 91',
  '2026-10-28 store.proceeds {"country":"au","sourceType":"Web referrer"} -7',
  '2026-10-28 store.campaign_page_views {"campaign":"spring-launch","country":"us"} 9',
  '2026-10-28 store.campaign_page_views {"campaign":"spring-launch","country":"gb"} 2',
  '2026-10-28 store.campaign_downloads {"campaign":"spring-launch","country":"us"} 2',
];

describe("the App Store Connect importer, on the recorded replies", () => {
  it("reads every report's daily instances and segments into the store's facts", async () => {
    const { fetch, asked, authorized } = await world();
    const { rows, logged } = await run(fetch);
    expect(rows.map(line)).toEqual(expected);

    // The ongoing request was found, so none was made.
    expect(asked[0]).toBe(`GET ${requestsUrl(RECORDED_APP_ID)}`);
    expect(asked.filter((a) => a.startsWith("POST"))).toEqual([]);
    // Every daily instance processed after the window opened, every segment of each; never the weekly one.
    expect(asked).toContain(`GET ${segmentsUrl("i-discovery-standard-1028")}`);
    expect(asked).toContain(`GET ${segmentUrl("discovery-standard-1029-reordered.tsv")}`);
    expect(asked.some((a) => a.includes("i-discovery-standard-week"))).toBe(false);
    // Apple's api is asked with the signed token; a segment's own signed address without it.
    asked.forEach((a, i) => {
      expect(authorized[i], a).toBe(!a.includes(SEGMENT_HOST));
    });
    expect(logged).toContainEqual({
      message: "report read",
      report: "App Store Discovery and Engagement Standard",
      instances: 2,
      segmentHosts: [SEGMENT_HOST],
      facts: 6,
    });
  });

  it("asks for the reports when the app has no ongoing request, and writes nothing that run", async () => {
    const none = { url: requestsUrl(RECORDED_APP_ID), body: { data: [], links: {} } };
    const { fetch, asked } = await world([none]);
    const { rows, logged } = await run(fetch);
    expect(asked).toEqual([`GET ${requestsUrl(RECORDED_APP_ID)}`, `POST ${CREATE_REQUEST_URL}`]);
    expect(rows).toEqual([]);
    expect(logged).toEqual([{ message: "reports requested", request: RECORDED_REQUEST_ID }]);
  });

  it("writes nothing, and says so, while Apple has made no reports yet", async () => {
    const reports = `https://api.appstoreconnect.apple.com/v1/analyticsReportRequests/${RECORDED_REQUEST_ID}/reports`;
    const { fetch } = await world([{ url: reports, body: { data: [] } }]);
    const { rows, logged } = await run(fetch);
    expect(rows).toEqual([]);
    expect(logged).toEqual([{ message: "no reports yet", request: RECORDED_REQUEST_ID }]);
  });

  it("fails with a plain sentence when Apple refuses to start the reports", async () => {
    const forbidden = {
      errors: [{ status: "403", code: "FORBIDDEN_ERROR", title: "This request is forbidden." }],
    };
    const { fetch } = await world([
      { url: requestsUrl(RECORDED_APP_ID), body: { data: [] } },
      { url: CREATE_REQUEST_URL, status: 403, body: forbidden },
    ]);
    const failing = run(fetch);
    await expect(failing).rejects.toThrow(ReportsRefused);
    await expect(failing).rejects.toThrow(REFUSED_TO_START);
    expect(REFUSED_TO_START).toBe(
      "App Store Connect refused to start the reports: make the request once with an Admin key.",
    );
  });

  it("says what Apple answered when it refuses a read", async () => {
    const unauthorized = {
      errors: [{ status: "401", title: "Authentication credentials are missing or invalid." }],
    };
    const { fetch } = await world([
      { url: requestsUrl(RECORDED_APP_ID), status: 401, body: unauthorized },
    ]);
    const failing = run(fetch);
    await expect(failing).rejects.toThrow(AppStoreConnectRefused);
    await expect(failing).rejects.toThrow(
      "App Store Connect answered 401: Authentication credentials are missing or invalid.",
    );
  });

  it("replaces a request Apple stopped for inactivity, and writes nothing that run", async () => {
    const stopped = {
      ...recordedRequest,
      id: "stopped-request",
      attributes: { accessType: "ONGOING", stoppedDueToInactivity: true },
    };
    const { fetch, asked } = await world([
      { url: requestsUrl(RECORDED_APP_ID), body: { data: [stopped] } },
    ]);
    const { rows, logged } = await run(fetch);
    expect(asked).toEqual([`GET ${requestsUrl(RECORDED_APP_ID)}`, `POST ${CREATE_REQUEST_URL}`]);
    expect(rows).toEqual([]);
    expect(logged).toEqual([{ message: "reports requested", request: RECORDED_REQUEST_ID }]);
  });

  it("fails naming a report Apple doesn't list", async () => {
    const reports = `https://api.appstoreconnect.apple.com/v1/analyticsReportRequests/${RECORDED_REQUEST_ID}/reports`;
    const only = { type: "analyticsReports", id: "r-crashes", attributes: { name: "App Crashes" } };
    const { fetch } = await world([{ url: reports, body: { data: [only] } }]);
    await expect(run(fetch)).rejects.toThrow(
      new ReportMissing(
        'Apple lists no report named "App Store Discovery and Engagement Standard". It lists: "App Crashes"',
      ),
    );
  });

  it("fails on a segment missing a column it needs", async () => {
    const { fetch } = await world([
      {
        url: segmentUrl("sessions-standard.tsv"),
        bytes: await gzipped("sessions-standard-no-sessions.tsv"),
        contentType: "application/a-gzip",
      },
    ]);
    await expect(run(fetch)).rejects.toThrow(ReportUnreadable);
  });

  it("reads only the instances that can hold a day of the window", async () => {
    const { fetch, asked } = await world();
    const { rows } = await run(fetch, { from: "2026-10-28", until: "2026-10-28" });
    expect(asked).not.toContain(`GET ${segmentsUrl("i-discovery-standard-1028")}`);
    expect(new Set(rows.map((r) => (r.kind === "fact" ? r.day : "")))).toEqual(
      new Set(["2026-10-28"]),
    );
  });

  it("follows a list's next page", async () => {
    const requests = requestsUrl(RECORDED_APP_ID);
    const next = `${requests}?cursor=Mg`;
    const { fetch, asked } = await world([
      { url: next, body: { data: [recordedRequest] } },
      { url: requests, body: { data: [], links: { next } } },
    ]);
    const { rows } = await run(fetch);
    expect(asked.slice(0, 2)).toEqual([`GET ${requests}`, `GET ${next}`]);
    expect(asked.filter((a) => a.startsWith("POST"))).toEqual([]);
    expect(rows).toHaveLength(expected.length);
  });
});

describe("Sales and Trends' Offer Redemption report", () => {
  const withVendor = { ...settings, vendorNumber: RECORDED_VENDOR_NUMBER };

  it("reads each creator's code's redemptions a day at a time, a day without a report as none", async () => {
    const { fetch, asked } = await world();
    const { rows, logged } = await run(fetch, window, withVendor);
    const codes = rows.map(line).filter((l) => l.includes("store.code_redemptions"));
    expect(codes).toEqual([
      '2026-10-27 store.code_redemptions {"offerCode":"MAYA","country":"us"} 2',
      '2026-10-27 store.code_redemptions {"offerCode":"MAYA","country":"au"} 1',
      '2026-10-27 store.code_redemptions {"offerCode":"LUNA","country":"us"} 1',
      // Its columns reordered and its date written 10/28/2026: read the same.
      '2026-10-28 store.code_redemptions {"offerCode":"MAYA","country":"us"} 3',
    ]);
    // A one-time code's blank row is nobody's code; the analytics facts are all still there.
    expect(rows.map(line).filter((l) => !l.includes("store.code_redemptions"))).toEqual(expected);
    // One call a day of the window, each with Apple's filters, signed.
    const sales = asked.filter((a) => a.includes("/v1/salesReports"));
    expect(sales).toHaveLength(7);
    expect(sales[0]).toBe(`GET ${redemptionUrl("2026-10-22")}`);
    expect(redemptionUrl("2026-10-22")).toBe(
      "https://api.appstoreconnect.apple.com/v1/salesReports?filter[frequency]=DAILY&filter[reportDate]=2026-10-22&filter[reportSubType]=SUMMARY&filter[reportType]=SUBSCRIPTION_OFFER_CODE_REDEMPTION&filter[vendorNumber]=85000000&filter[version]=1_0",
    );
    expect(logged).toContainEqual({
      message: "report read",
      report: "Subscription Offer Redemption",
      days: 2,
      facts: 4,
    });
  });

  it("isn't asked without a vendor number", async () => {
    const { fetch, asked } = await world();
    await run(fetch);
    expect(asked.some((a) => a.includes("/v1/salesReports"))).toBe(false);
  });

  it("says what Apple answered when it refuses a day", async () => {
    const refused = {
      url: redemptionUrl("2026-10-22"),
      status: 403,
      body: { errors: [{ status: "403", title: "This request is forbidden." }] },
    };
    const { fetch } = await world([refused]);
    await expect(run(fetch, window, withVendor)).rejects.toThrow(
      "App Store Connect answered 403: This request is forbidden.",
    );
  });
});

describe("whether it can run", () => {
  it("waits for the app id, with a sentence that needs no project's name", () => {
    const ready = appStoreConnectImporter.ready;
    expect(ready?.({ ...settings, appId: undefined })).toBe(NO_APP_ID);
    expect(NO_APP_ID).toBe("This project has no App Store id yet.");
    expect(ready?.(settings)).toBe(true);
  });

  it("declares every metric its reports fill, and the default window", () => {
    expect(appStoreConnectImporter.source).toBe("app-store-connect");
    expect(appStoreConnectImporter.metrics).toHaveLength(11);
    expect(appStoreConnectImporter.metrics).toContain("store.code_redemptions");
    expect(appStoreConnectImporter.events).toEqual([]);
    expect(appStoreConnectImporter.window(new Date("2026-10-30T12:00:00Z"))).toEqual({
      from: "2026-10-23",
      until: "2026-10-29",
    });
  });
});
