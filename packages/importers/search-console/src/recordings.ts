import { TOKEN_URL } from "@piggy/connector-search-console";
import type { Recording } from "@piggy/core";
import { queryUrl } from "./google.ts";
import { dimensionsOf, questions } from "./questions.ts";
import { RECORDED_SITE } from "./recorded.ts";

export { RECORDED_SITE, RECORDED_WINDOW } from "./recorded.ts";

/** The access token the recorded grant gives. */
export const RECORDED_TOKEN = "ya29.recorded-access-token";

interface Reply {
  rows?: readonly unknown[];
  responseAggregationType: string;
}

const fixture = async (loaded: Promise<{ default: Reply }>): Promise<Reply> =>
  (await loaded).default;

/**
 * Each question's pages, as Google sent them, the last one past the last
 * row and so with none: the totals on two pages of rows, the queries on
 * one. Written by hand from Google's "Search Analytics: query" reference
 * (no key has been made yet), on `RECORDED_SITE` over `RECORDED_WINDOW`:
 * Sydney's page in Australia on two days of different impressions, a
 * country outside core's storefronts (Brazil, `bra`), a page with no
 * clicks.
 */
const pagesOf = async (): Promise<Record<(typeof questions)[number]["name"], Reply[]>> => ({
  pages: [
    await fixture(import("../fixtures/pages-0.json", { with: { type: "json" } })),
    await fixture(import("../fixtures/pages-1.json", { with: { type: "json" } })),
    await fixture(import("../fixtures/pages-2.json", { with: { type: "json" } })),
  ],
  queries: [
    await fixture(import("../fixtures/queries-0.json", { with: { type: "json" } })),
    await fixture(import("../fixtures/queries-1.json", { with: { type: "json" } })),
  ],
});

/**
 * The importer's recorded replies: the service account's grant, then each
 * page of each question, told apart by what the POST body asks (its
 * dimensions and its `startRow`), since every question goes to one address.
 */
export const recordings = async (): Promise<Recording[]> => {
  const pages = await pagesOf();
  const grant: Recording = {
    url: TOKEN_URL,
    body: { access_token: RECORDED_TOKEN, expires_in: 3599, token_type: "Bearer" },
  };
  return [
    grant,
    ...questions.flatMap((question) => {
      let startRow = 0;
      return pages[question.name].map((body): Recording => {
        const recording = {
          url: queryUrl(RECORDED_SITE),
          sent: { dimensions: dimensionsOf(question), startRow },
          body,
        };
        startRow += body.rows?.length ?? 0;
        return recording;
      });
    }),
  ];
};
