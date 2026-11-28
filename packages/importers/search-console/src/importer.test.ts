import {
  SearchConsoleSecret,
  SearchConsoleSettings,
  TOKEN_URL,
} from "@piggy/connector-search-console";
import type { LedgerRow, Recording } from "@piggy/core";
import { replayFetch } from "@piggy/fetch";
import { series, total } from "@piggy/metrics";
import { exportPKCS8, generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import {
  queryUrl,
  ROW_LIMIT,
  SearchAnalyticsResponseError,
  SearchConsoleRefused,
} from "./google.ts";
import { NO_SITE, searchConsoleImporter } from "./importer.ts";
import { RECORDED_SITE, RECORDED_TOKEN, RECORDED_WINDOW, recordings } from "./recordings.ts";

const keys = await generateKeyPair("RS256", { extractable: true });
const secret = SearchConsoleSecret.parse({
  serviceAccount: JSON.stringify({
    type: "service_account",
    private_key_id: "0123456789abcdef0123456789abcdef01234567",
    private_key: await exportPKCS8(keys.privateKey),
    client_email: "piggy@piggy-test.iam.gserviceaccount.com",
  }),
});
const settings = SearchConsoleSettings.parse({ siteUrl: RECORDED_SITE });

interface Asked {
  method: string;
  url: string;
  authorization: string | null;
  body: Record<string, unknown> | undefined;
}

/** The recorded world, with some replies put first; every request kept. */
const world = async (first: Recording[] = []) => {
  const replay = replayFetch([...first, ...(await recordings())]);
  const asked: Asked[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const text = await request.clone().text();
    asked.push({
      method: request.method,
      url: request.url,
      authorization: request.headers.get("authorization"),
      body: request.url === TOKEN_URL || text === "" ? undefined : JSON.parse(text),
    });
    return replay(request);
  };
  return { fetch, asked };
};

const run = async (fetch: typeof globalThis.fetch, window = RECORDED_WINDOW) => {
  const rows: LedgerRow[] = [];
  const logged: unknown[] = [];
  const ctx = {
    settings,
    secret,
    fetch,
    signal: new AbortController().signal,
    log: (message: string, data?: Record<string, unknown>) => logged.push({ message, ...data }),
  };
  for await (const row of searchConsoleImporter.run(window, ctx)) rows.push(row);
  return { rows, logged };
};

const line = (row: LedgerRow) =>
  row.kind === "fact" ? `${row.day} ${row.metric} ${JSON.stringify(row.dims)} ${row.value}` : "";

const sydney = "https://example.com/cities/sydney";

/** What the totals' first page asks: a reply recorded for it is put before the world's own. */
const totalsFirstPage = { dimensions: ["date", "page", "country"], startRow: 0 };

/** Every fact of the recorded replies, worked out by hand from the fixtures. */
const expected = [
  `2026-10-26 web.impressions {"page":"${sydney}","country":"au"} 120`,
  `2026-10-26 web.clicks {"page":"${sydney}","country":"au"} 3`,
  `2026-10-26 web.position {"page":"${sydney}","country":"au"} 8.5`,
  `2026-10-26 web.impressions {"page":"${sydney}","country":"us"} 40`,
  `2026-10-26 web.clicks {"page":"${sydney}","country":"us"} 1`,
  `2026-10-26 web.position {"page":"${sydney}","country":"us"} 12`,
  '2026-10-26 web.impressions {"page":"https://example.com/","country":"us"} 30',
  '2026-10-26 web.clicks {"page":"https://example.com/","country":"us"} 4',
  '2026-10-26 web.position {"page":"https://example.com/","country":"us"} 3.2',
  `2026-10-27 web.impressions {"page":"${sydney}","country":"au"} 80`,
  `2026-10-27 web.clicks {"page":"${sydney}","country":"au"} 5`,
  `2026-10-27 web.position {"page":"${sydney}","country":"au"} 6`,
  '2026-10-27 web.impressions {"page":"https://example.com/cities/auckland","country":"nz"} 15',
  '2026-10-27 web.clicks {"page":"https://example.com/cities/auckland","country":"nz"} 0',
  '2026-10-27 web.position {"page":"https://example.com/cities/auckland","country":"nz"} 21.4',
  '2026-10-27 web.impressions {"page":"https://example.com/cities/sao-paulo","country":"bra"} 9',
  '2026-10-27 web.clicks {"page":"https://example.com/cities/sao-paulo","country":"bra"} 1',
  '2026-10-27 web.position {"page":"https://example.com/cities/sao-paulo","country":"bra"} 14',
  '2026-10-26 web.query_impressions {"query":"uv index sydney","country":"au"} 70',
  '2026-10-26 web.query_clicks {"query":"uv index sydney","country":"au"} 2',
  '2026-10-26 web.query_position {"query":"uv index sydney","country":"au"} 7',
  '2026-10-26 web.query_impressions {"query":"sunscreen reminder","country":"us"} 25',
  '2026-10-26 web.query_clicks {"query":"sunscreen reminder","country":"us"} 1',
  '2026-10-26 web.query_position {"query":"sunscreen reminder","country":"us"} 11',
  '2026-10-27 web.query_impressions {"query":"uv index sydney","country":"au"} 30',
  '2026-10-27 web.query_clicks {"query":"uv index sydney","country":"au"} 3',
  '2026-10-27 web.query_position {"query":"uv index sydney","country":"au"} 3',
];

describe("the Search Console importer, on replayed replies", () => {
  it("reads two pages of totals and one of queries into hand-worked facts", async () => {
    const { fetch, asked } = await world();
    const { rows, logged } = await run(fetch);
    expect(rows.map(line)).toEqual(expected);
    expect(logged).toEqual([
      { message: "query read", question: "pages", pages: 2, rows: 6, facts: 18 },
      { message: "query read", question: "queries", pages: 1, rows: 3, facts: 9 },
    ]);
    // One grant, then each question page after page, until a page comes back empty.
    expect(asked.map((a) => [a.method, a.url, a.body?.startRow])).toEqual([
      ["POST", TOKEN_URL, undefined],
      ["POST", queryUrl(RECORDED_SITE), 0],
      ["POST", queryUrl(RECORDED_SITE), 3],
      ["POST", queryUrl(RECORDED_SITE), 6],
      ["POST", queryUrl(RECORDED_SITE), 0],
      ["POST", queryUrl(RECORDED_SITE), 3],
    ]);
  });

  it("asks as Google's reference says: the window in its days, final data, web results", async () => {
    const { fetch, asked } = await world();
    await run(fetch);
    const [grant, ...queries] = asked;
    expect(grant?.authorization).toBeNull();
    expect(queryUrl(RECORDED_SITE)).toBe(
      "https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aexample.com/searchAnalytics/query",
    );
    expect(queryUrl("https://example.com/")).toBe(
      "https://www.googleapis.com/webmasters/v3/sites/https%3A%2F%2Fexample.com%2F/searchAnalytics/query",
    );
    for (const query of queries) {
      expect(query.authorization).toBe(`Bearer ${RECORDED_TOKEN}`);
      expect(query.body).toMatchObject({
        startDate: "2026-10-20",
        endDate: "2026-10-29",
        type: "web",
        dataState: "final",
        rowLimit: ROW_LIMIT,
      });
    }
    expect(queries.map((q) => q.body?.dimensions)).toEqual([
      ["date", "page", "country"],
      ["date", "page", "country"],
      ["date", "page", "country"],
      ["date", "query", "country"],
      ["date", "query", "country"],
    ]);
  });

  it("writes the same rows when the same window is read again", async () => {
    const first = await run((await world()).fetch);
    const again = await run((await world()).fetch);
    expect(again.rows).toEqual(first.rows);
  });

  it("keeps a country by its storefront code, and one outside the table as Google wrote it", async () => {
    const { rows } = await run((await world()).fetch);
    const countries = new Set(rows.map((row) => (row.kind === "fact" ? row.dims?.country : "")));
    expect(countries).toEqual(new Set(["au", "us", "nz", "bra"]));
  });

  it("names a refused grant in Google's words, and asks nothing more", async () => {
    const { fetch, asked } = await world([
      {
        url: TOKEN_URL,
        status: 400,
        body: { error: "invalid_grant", error_description: "Invalid JWT Signature." },
      },
    ]);
    await expect(run(fetch)).rejects.toThrow(
      new SearchConsoleRefused(
        "Google refused the service account's grant, 400: invalid_grant (Invalid JWT Signature.)",
      ),
    );
    expect(asked).toHaveLength(1);
  });

  it("names a refused query in Search Console's words", async () => {
    const message = "User does not have sufficient permission for site 'sc-domain:example.com'.";
    const { fetch } = await world([
      {
        url: queryUrl(RECORDED_SITE),
        sent: totalsFirstPage,
        status: 403,
        body: { error: { code: 403, message, status: "PERMISSION_DENIED" } },
      },
    ]);
    await expect(run(fetch)).rejects.toThrow(
      new SearchConsoleRefused(`Search Console answered 403: ${message}`),
    );
  });

  it("refuses a reply or a row that isn't the reference's", async () => {
    const page = (rows: unknown): Recording[] => [
      { url: queryUrl(RECORDED_SITE), sent: totalsFirstPage, body: { rows } },
    ];
    const bad = {
      body: { keys: ["2026-10-26", "https://example.com/", "usa"], clicks: "4" },
      keys: { keys: ["2026-10-26", "usa"], clicks: 1, impressions: 2, position: 3 },
      outside: {
        keys: ["2026-10-19", "https://example.com/", "usa"],
        clicks: 1,
        impressions: 2,
        position: 3,
      },
    };
    await expect(run((await world(page([bad.body]))).fetch)).rejects.toThrow(
      /Search Console answered the pages with something else/,
    );
    await expect(run((await world(page([bad.keys]))).fetch)).rejects.toThrow(
      /keys \["2026-10-26","usa"\], not date, page, country/,
    );
    await expect(run((await world(page([bad.outside]))).fetch)).rejects.toThrow(
      new SearchAnalyticsResponseError(
        "A row of the pages is for 2026-10-19, outside 2026-10-20 to 2026-10-29",
      ),
    );
  });

  it("is ready once the connection names a property, and reads the last 10 days again", () => {
    expect(searchConsoleImporter.ready?.(settings)).toBe(true);
    expect(searchConsoleImporter.ready?.({ siteUrl: "" })).toBe(NO_SITE);
    expect(searchConsoleImporter.window(new Date("2026-10-30T11:30:00Z"))).toEqual({
      from: "2026-10-20",
      until: "2026-10-29",
    });
  });
});

describe("the web's position, weighed by impressions", () => {
  it("is the week's average over both days, each day by its impressions", async () => {
    const { rows } = await run((await world()).fetch);
    const facts = rows.flatMap((row) => (row.kind === "fact" ? [{ dims: {}, ...row }] : []));
    // Sydney's page in Australia: (120 × 8.5 + 80 × 6) ÷ (120 + 80) = 1500 ÷ 200.
    const inAustralia = { page: sydney, country: "au" };
    expect(total(facts, "web.position", inAustralia)).toBe(7.5);
    const week = series(facts, "web.position", { grain: "week", where: inAustralia });
    expect(week.lines).toEqual([{ key: null, points: [{ period: "2026-10-26", value: 7.5 }] }]);
    // Never the sum (14.5), nor the last day's (6).
    // "uv index sydney" in Australia: (70 × 7 + 30 × 3) ÷ (70 + 30) = 580 ÷ 100.
    const query = { query: "uv index sydney", country: "au" };
    expect(total(facts, "web.query_position", query)).toBeCloseTo(5.8, 10);
    // The whole site's week: (120×8.5 + 40×12 + 30×3.2 + 80×6 + 15×21.4 + 9×14) ÷ 294
    // = (1020 + 480 + 96 + 480 + 321 + 126) ÷ 294 = 2523 ÷ 294.
    expect(total(facts, "web.position")).toBeCloseTo(2523 / 294, 10);
    expect(total(facts, "web.impressions")).toBe(294);
  });
});
