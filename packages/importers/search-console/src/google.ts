import {
  grantToken,
  messageOf,
  type SearchConsoleSecret,
  type SearchConsoleSettings,
} from "@piggy/connector-search-console";
import type { ImporterContext, ImportWindow } from "@piggy/core";
import { z } from "zod";
import { dimensionsOf, type Question } from "./questions.ts";

/** Where Search Analytics lives (Google's "Search Analytics: query" reference). */
export const API_URL = "https://www.googleapis.com/webmasters/v3";

/** The query's address: the property, URL-encoded (`sc-domain%3Aexample.com`). */
export const queryUrl = (siteUrl: string) =>
  `${API_URL}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;

/** The most rows Google sends on one page: "Valid range is 1–25,000". */
export const ROW_LIMIT = 25_000;

/** Google refused the grant, or the query. */
export class SearchConsoleRefused extends Error {
  override readonly name = "SearchConsoleRefused";
}

/** Search Console answered with a body or a row that isn't the one its reference shows. */
export class SearchAnalyticsResponseError extends Error {
  override readonly name = "SearchAnalyticsResponseError";
}

/** One row of a reply: only the fields read. `ctr` is clicks over impressions, and isn't kept. */
const Row = z.object({
  keys: z.array(z.string()),
  clicks: z.number(),
  impressions: z.number(),
  position: z.number(),
});
export type Row = z.infer<typeof Row>;

/** A reply. Google leaves `rows` out of a page past the last row. */
const Reply = z.object({ rows: z.array(Row).default([]) });

/**
 * One page of a question, over the window. The window's days are Pacific
 * Time, as Google reads `startDate` and `endDate`. `final` asks only for
 * days that have settled, so the latest, still incomplete, are left out.
 */
export const bodyOf = (question: Question, window: ImportWindow, startRow: number) => ({
  startDate: window.from,
  endDate: window.until,
  dimensions: dimensionsOf(question),
  type: "web",
  dataState: "final",
  rowLimit: ROW_LIMIT,
  startRow,
});

/**
 * Search Analytics, through the gentle fetch, as the connection's service
 * account. Its access token comes from the connector's own `grantToken`,
 * once for the import.
 */
export const searchAnalytics = ({
  settings,
  secret,
  fetch,
  signal,
}: Pick<
  ImporterContext<SearchConsoleSettings, SearchConsoleSecret>,
  "settings" | "secret" | "fetch" | "signal"
>) => {
  let granted: Promise<string> | undefined;
  const token = () => {
    granted ??= grantToken(secret, { fetch, signal }).then((grant) => {
      if (!grant.ok) throw new SearchConsoleRefused(grant.message);
      return grant.token;
    });
    return granted;
  };

  const page = async (question: Question, window: ImportWindow, startRow: number) => {
    const url = queryUrl(settings.siteUrl);
    const response = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await token()}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(bodyOf(question, window, startRow)),
      signal,
    });
    if (!response.ok) throw new SearchConsoleRefused(await messageOf(response));
    const reply = Reply.safeParse(await response.json().catch(() => undefined));
    if (!reply.success) {
      throw new SearchAnalyticsResponseError(
        `Search Console answered the ${question.name} with something else: ${reply.error.message}`,
      );
    }
    return reply.data.rows;
  };

  return {
    /**
     * Every row of a question over the window, a page at a time. It asks
     * again from where the last page ended until a page comes back empty:
     * Google answers a `startRow` past its last row with "zero rows", and
     * promises nothing of a page shorter than the limit.
     */
    async *pages(question: Question, window: ImportWindow): AsyncIterable<Row[]> {
      for (let startRow = 0; ; ) {
        const rows = await page(question, window, startRow);
        if (rows.length === 0) return;
        yield rows;
        startRow += rows.length;
      }
    },
  };
};
