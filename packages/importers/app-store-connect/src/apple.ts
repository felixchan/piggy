import {
  API_URL,
  type AppStoreConnectSecret,
  type AppStoreConnectSettings,
  messageOf,
  signToken,
} from "@piggy/connector-app-store-connect";
import { Day, type ImporterContext } from "@piggy/core";
import { z } from "zod";

/** Where the Analytics Reports api's resources live. */
export const V1 = `${API_URL}/v1`;

export const requestsUrl = (appId: string) => `${V1}/apps/${appId}/analyticsReportRequests`;
export const CREATE_REQUEST_URL = `${V1}/analyticsReportRequests`;
export const reportsUrl = (requestId: string) =>
  `${V1}/analyticsReportRequests/${requestId}/reports`;
export const instancesUrl = (reportId: string) => `${V1}/analyticsReports/${reportId}/instances`;
export const segmentsUrl = (instanceId: string) =>
  `${V1}/analyticsReportInstances/${instanceId}/segments`;

/** What Apple answered when asked to start the reports, and the key's role couldn't. */
export const REFUSED_TO_START =
  "App Store Connect refused to start the reports: make the request once with an Admin key.";

/** App Store Connect answered with an error. */
export class AppStoreConnectRefused extends Error {
  override readonly name = "AppStoreConnectRefused";
}

/** The key may read the reports but not ask for them. */
export class ReportsRefused extends Error {
  override readonly name = "ReportsRefused";
}

/** App Store Connect answered with a body that isn't the one its documentation shows. */
export class AnalyticsResponseError extends Error {
  override readonly name = "AnalyticsResponseError";
}

/** The api's list replies, JSON:API: a page of items and the next page's address. Only the fields read. */
const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({
    data: z.array(item),
    links: z.object({ next: z.url().optional() }).optional(),
  });

interface Page<T> {
  data: T[];
  links?: { next?: string };
}

const ReportRequest = z.object({
  id: z.string(),
  attributes: z.object({
    accessType: z.string(),
    stoppedDueToInactivity: z.boolean().optional(),
  }),
});
const CreatedRequest = z.object({ data: ReportRequest });
const AppleReport = z.object({ id: z.string(), attributes: z.object({ name: z.string() }) });
const Instance = z.object({
  id: z.string(),
  attributes: z.object({ granularity: z.string(), processingDate: Day }),
});
const Segment = z.object({ id: z.string(), attributes: z.object({ url: z.url() }) });

export type ReportRequest = z.infer<typeof ReportRequest>;
export type Instance = z.infer<typeof Instance>;

/** The two leading bytes of every gzip file. */
const GZIP = [0x1f, 0x8b] as const;

/**
 * A segment's text. A segment is a gzipped file; were it ever sent with
 * `Content-Encoding: gzip`, fetch would have opened it already, so only
 * gzip's own bytes are opened.
 */
const textOf = async (bytes: Uint8Array<ArrayBuffer>): Promise<string> => {
  const stream = new Blob([bytes]).stream();
  const gzipped = bytes[0] === GZIP[0] && bytes[1] === GZIP[1];
  return new Response(
    gzipped ? stream.pipeThrough(new DecompressionStream("gzip")) : stream,
  ).text();
};

/** What a signed call to Apple needs: the connection opened, and the gentle fetch. */
type AppleContext = Pick<
  ImporterContext<AppStoreConnectSettings, AppStoreConnectSecret>,
  "settings" | "secret" | "fetch" | "signal"
>;

/** One call to Apple's api, signed with the connector's own `signToken`, afresh. */
const signedCall =
  ({ settings, secret, fetch, signal }: AppleContext) =>
  async (url: string, init: { method?: string; body?: unknown; accept?: string } = {}) =>
    fetch(url, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${await signToken(settings, secret)}`,
        accept: init.accept ?? "application/json",
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal,
    });

/**
 * Apple's Analytics Reports api, through the gentle fetch: a request for
 * the app's reports, the request's reports, each report's instances, each
 * instance's segments, and each segment's file. Every call is signed with
 * the connector's own `signToken`, afresh; a segment's address is already
 * signed by Apple and is fetched as given.
 */
export const analyticsApi = (ctx: AppleContext) => {
  const { fetch, signal } = ctx;
  const call = signedCall(ctx);

  const read = async <T extends z.ZodType>(schema: T, url: string, response: Response) => {
    if (!response.ok) throw new AppStoreConnectRefused(await messageOf(response));
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) {
      throw new AnalyticsResponseError(
        `App Store Connect answered ${new URL(url).pathname} with something else: ${parsed.error.message}`,
      );
    }
    return parsed.data as z.output<T>;
  };

  /** Every item of a list, page after page. */
  const all = async <T extends z.ZodType>(item: T, url: string): Promise<z.output<T>[]> => {
    const items: z.output<T>[] = [];
    for (let next: string | undefined = url; next !== undefined; ) {
      const page: Page<z.output<T>> = await read(pageOf(item), next, await call(next));
      items.push(...page.data);
      next = page.links?.next;
    }
    return items;
  };

  return {
    /** The app's report requests. */
    requests: (appId: string) => all(ReportRequest, requestsUrl(appId)),

    /** Asks Apple to make the app's reports every day from now on. */
    startReports: async (appId: string): Promise<ReportRequest> => {
      const response = await call(CREATE_REQUEST_URL, {
        method: "POST",
        body: {
          data: {
            type: "analyticsReportRequests",
            attributes: { accessType: "ONGOING" },
            relationships: { app: { data: { type: "apps", id: appId } } },
          },
        },
      });
      if (response.status === 403) throw new ReportsRefused(REFUSED_TO_START);
      return (await read(CreatedRequest, CREATE_REQUEST_URL, response)).data;
    },

    /** A request's reports, by name. */
    reports: async (requestId: string) =>
      (await all(AppleReport, reportsUrl(requestId))).map(({ id, attributes }) => ({
        id,
        name: attributes.name,
      })),

    /** A report's daily instances, oldest first. */
    dailyInstances: async (reportId: string): Promise<Instance[]> =>
      (await all(Instance, instancesUrl(reportId)))
        .filter((instance) => instance.attributes.granularity === "DAILY")
        .sort((a, b) => a.attributes.processingDate.localeCompare(b.attributes.processingDate)),

    /**
     * The addresses of an instance's segments: each a part of the instance's
     * file, valid for 5 minutes, so download them straight away.
     */
    segments: async (instanceId: string): Promise<string[]> =>
      (await all(Segment, segmentsUrl(instanceId))).map((segment) => segment.attributes.url),

    /** A segment's file, as text. */
    download: async (url: string): Promise<string> => {
      const response = await fetch(url, { signal });
      if (!response.ok) {
        throw new AppStoreConnectRefused(`A report segment answered ${response.status}`);
      }
      return textOf(new Uint8Array(await response.arrayBuffer()));
    },
  };
};

export type AnalyticsApi = ReturnType<typeof analyticsApi>;

/** A Sales and Trends report's filter, as `GET /v1/salesReports` takes it. */
export interface SalesFilter {
  reportType: string;
  reportSubType: string;
  frequency: "DAILY";
  version: string;
}

/**
 * One day of a Sales and Trends report: `GET /v1/salesReports`, its
 * filters as Apple's page writes them (`filter[reportType]=…`).
 */
export const salesReportUrl = (vendorNumber: string, filter: SalesFilter, day: Day): string =>
  `${V1}/salesReports?${[
    ["frequency", filter.frequency],
    ["reportDate", day],
    ["reportSubType", filter.reportSubType],
    ["reportType", filter.reportType],
    ["vendorNumber", vendorNumber],
    ["version", filter.version],
  ]
    .map(([name, value]) => `filter[${name}]=${value}`)
    .join("&")}`;

/**
 * Apple's Sales and Trends reports, through the gentle fetch: one report's
 * day, gzipped text as Apple sends it. A day Apple has no report for
 * answers 404, read as no rows: Apple makes the Offer Redemption report
 * only on a day with "at least one redemption" (its availability page).
 */
export const salesApi = (ctx: AppleContext) => {
  const call = signedCall(ctx);
  return {
    /** A report's day as text, or null when Apple has none for it. */
    day: async (url: string): Promise<string | null> => {
      const response = await call(url, { accept: "application/a-gzip" });
      if (response.status === 404) return null;
      if (!response.ok) throw new AppStoreConnectRefused(await messageOf(response));
      return textOf(new Uint8Array(await response.arrayBuffer()));
    },
  };
};

export type SalesApi = ReturnType<typeof salesApi>;
