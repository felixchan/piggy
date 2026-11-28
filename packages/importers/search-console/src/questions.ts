import type { Dimension, MetricKey } from "@piggy/core";

/** What each row of Search Analytics measures, by the reply's own names. */
export const measures = ["impressions", "clicks", "position"] as const;
export type Measure = (typeof measures)[number];

/**
 * One question asked of Search Analytics: grouped by date, by a dimension of
 * its own and by country, and each of a row's measures a metric. Google's
 * dimension names are the ledger's (`page`, `query`, `country`).
 */
export interface Question {
  /** Its name in the import's log. */
  name: string;
  /** The dimension it groups by beside date and country: the dim its facts carry. */
  by: Extract<Dimension, "page" | "query">;
  metrics: Readonly<Record<Measure, MetricKey>>;
}

/**
 * **The whole mapping.** The totals, by page and country; and the queries,
 * by query and country, which Google thins out (it withholds rare queries),
 * so they are metrics of their own and never the totals. A new split is one
 * row here.
 */
export const questions = [
  {
    name: "pages",
    by: "page",
    metrics: { impressions: "web.impressions", clicks: "web.clicks", position: "web.position" },
  },
  {
    name: "queries",
    by: "query",
    metrics: {
      impressions: "web.query_impressions",
      clicks: "web.query_clicks",
      position: "web.query_position",
    },
  },
] as const satisfies readonly Question[];

/** The dimensions a question asks for, in the order each row's `keys` come back. */
export const dimensionsOf = (question: Question) => ["date", question.by, "country"] as const;

/** Every metric the questions write. */
export const askedMetrics: readonly MetricKey[] = questions.flatMap((question) =>
  measures.map((measure) => question.metrics[measure]),
);
