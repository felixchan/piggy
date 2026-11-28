import { type LedgerRow, rowCheck } from "@piggy/core";
import { replayFetch } from "@piggy/fetch";
import { describe, expect, it } from "vitest";
import { RevenueCatResponseError } from "./api.ts";
import { revenueCatImporter } from "./importer.ts";
import { RECORDED_PROJECT, RECORDED_WINDOW, recordings } from "./recordings.ts";

const apiKey = "sk_importer0123456789abcdef";

/** The importer over the recordings: every row, every request, every log line. */
const replay = async (window = RECORDED_WINDOW, settings = { projectId: RECORDED_PROJECT }) => {
  const replies = replayFetch(await recordings());
  const asked: { url: URL; authorization: string | null }[] = [];
  const logged: string[] = [];
  const rows: LedgerRow[] = [];
  const ctx = {
    settings,
    secret: { apiKey },
    fetch: (async (input, init) => {
      asked.push({
        url: new URL(String(input)),
        authorization: new Headers(init?.headers).get("authorization"),
      });
      return replies(input, init);
    }) as typeof fetch,
    signal: new AbortController().signal,
    log: (message: string, data?: Record<string, unknown>) =>
      logged.push(JSON.stringify({ message, ...data })),
  };
  for await (const row of revenueCatImporter.run(window, ctx)) rows.push(row);
  return { rows, asked, logged };
};

const check = rowCheck(revenueCatImporter);

describe("the daily facts, replayed", () => {
  it("land as a fact a day for each measure the charts keep, each a declared metric", async () => {
    const { rows } = await replay();
    const facts = rows.map(check).filter((row) => row.kind === "fact");
    // Eight charts, ten measures kept, seven days.
    expect(facts).toHaveLength(70);
    const byMetric = (metric: string) =>
      facts.filter((f) => f.metric === metric).map((f) => [f.day, f.value]);
    expect(byMetric("subs.active")).toEqual([
      ["2026-10-22", 40],
      ["2026-10-23", 41],
      ["2026-10-24", 41],
      ["2026-10-25", 43],
      ["2026-10-26", 44],
      ["2026-10-27", 44],
      ["2026-10-28", 46],
    ]);
    expect(byMetric("subs.active_trials").map(([, v]) => v)).toEqual([12, 13, 15, 14, 14, 13, 15]);
    expect(byMetric("subs.mrr").at(-1)).toEqual(["2026-10-28", 352.46]);
    // The revenue chart's first measure is the revenue; its second, the transactions, is not read.
    expect(byMetric("subs.revenue").map(([, v]) => v)).toEqual([
      19.98, 9.99, 0, 69.98, 9.99, 0, 29.97,
    ]);
    expect(facts.every((f) => Object.keys(f.dims).length === 0)).toBe(true);
  });

  it("keeps the counts each rate chart gives, never its rate", async () => {
    const { rows } = await replay();
    const facts = rows.map(check).filter((row) => row.kind === "fact");
    const values = (metric: string) => facts.filter((f) => f.metric === metric).map((f) => f.value);
    expect(values("subs.trials_new")).toEqual([3, 4, 4, 2, 3, 2, 4]);
    expect(values("subs.paid_new")).toEqual([1, 2, 1, 2, 1, 0, 2]);
    expect(values("subs.churn_actives")).toEqual([40, 41, 41, 43, 44, 44, 46]);
    expect(values("subs.churn_expired")).toEqual([0, 1, 0, 0, 1, 0, 0]);
    expect(values("subs.transactions")).toEqual([2, 1, 0, 2, 1, 0, 3]);
    expect(values("subs.refunds")).toEqual([0, 0, 0, 1, 0, 0, 0]);
  });

  it("refuses a chart whose measures came in another order, naming what it gave", async () => {
    const recorded = await recordings();
    const churn = recorded.find((r) => r.url.endsWith("/charts/churn"));
    if (!churn || !("body" in churn)) throw new Error("no churn recording");
    const body = churn.body as { measures: unknown[]; values: number[][] };
    const swapped = {
      ...body,
      measures: [{ display_name: "Churn Rate", unit: "%" }, ...body.measures.slice(0, 2)],
    };
    const replies = replayFetch(
      recorded.map((r) => (r === churn ? { url: r.url, body: swapped } : r)),
    );
    const ctx = {
      settings: { projectId: RECORDED_PROJECT },
      secret: { apiKey },
      fetch: replies,
      signal: new AbortController().signal,
      log: () => {},
    };
    const drain = async () => {
      for await (const _ of revenueCatImporter.run(RECORDED_WINDOW, ctx));
    };
    await expect(drain()).rejects.toThrow(
      "RevenueCat's churn chart gives the measures Churn Rate (%), Actives (#), Churned Actives (#); Piggy reads #, # first",
    );
  });

  it("asks each chart at the day resolution its options name, realtime, in USD, over the window", async () => {
    const { asked } = await replay();
    const charted = asked.filter((a) => /\/charts\/\w+$/.test(a.url.pathname));
    expect(charted.map((a) => a.url.pathname.split("/").at(-1))).toEqual([
      "actives",
      "trials",
      "mrr",
      "revenue",
      "trials_new",
      "actives_new",
      "churn",
      "refund_rate",
    ]);
    for (const { url } of charted) {
      expect(Object.fromEntries(url.searchParams)).toEqual({
        realtime: "true",
        resolution: "0",
        start_date: "2026-10-22",
        end_date: "2026-10-28",
        currency: "USD",
      });
    }
    expect(asked.filter((a) => a.url.pathname.endsWith("/options"))).toHaveLength(8);
    for (const a of asked) expect(a.authorization).toBe(`Bearer ${apiKey}`);
  });

  it("refuses a chart whose points fall outside the days asked for", async () => {
    await expect(replay({ from: "2026-11-01", until: "2026-11-07" })).rejects.toThrow(
      RevenueCatResponseError,
    );
  });
});

describe("the backfill, replayed", () => {
  it("walks two pages of customers, and keeps each paid transaction as a purchase or a renewal", async () => {
    const { rows, asked, logged } = await replay();
    const events = rows.map(check).filter((row) => row.kind === "event");
    expect(events.map((e) => [e.eventId, e.type, e.price, e.proceeds, e.environment])).toEqual([
      // The proceeds as RevenueCat gives them (`revenue_in_usd.proceeds`).
      ["txn:2000000700000002", "purchased", 9.99, 8.49, "production"],
      ["txn:2000000700000003", "renewed", 9.99, 8.49, "production"],
      ["txn:2000000700000004", "purchased", 59.99, 50.99, "production"],
      ["txn:2000000700000005", "purchased", 4.99, 4.24, "sandbox"],
    ]);
    // REST v2 carries no offer and no attribute: only the webhook brings them.
    expect(events.every((e) => e.offer === null && e.campaign === null)).toBe(true);
    expect(events[2]).toMatchObject({
      subscriber: "$RCAnonymousID:9a8b7c6d5e4f40312a1b0c9d8e7f6a5b",
      product: "tidewise.yearly",
      country: "AU",
      store: "app_store",
      occurredAt: new Date("2026-10-20T09:00:00Z"),
      expiresAt: new Date("2027-10-20T09:00:00Z"),
    });

    const listed = asked.filter((a) => a.url.pathname.endsWith("/customers"));
    expect(listed.map((a) => a.url.searchParams.get("starting_after"))).toEqual([
      null,
      "$RCAnonymousID:9a8b7c6d5e4f40312a1b0c9d8e7f6a5b",
    ]);
    const walked = logged.find((line) => line.includes("backfill walked"));
    expect(JSON.parse(walked ?? "{}")).toMatchObject({
      customers: 3,
      subscriptions: 3,
      transactions: 5,
      kept: 4,
      unpaid: 1,
    });
  });

  it("never keeps the customers' emails or names, in a row or a log line", async () => {
    const { rows, logged } = await replay();
    const seen = JSON.stringify(rows) + logged.join("\n");
    for (const word of ["@example.com", "Jane Roe", "John Doe", "Sam Poe", "$email"]) {
      expect(seen).not.toContain(word);
    }
  });
});
