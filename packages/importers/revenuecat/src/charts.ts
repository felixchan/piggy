import { dayOf, type ImportWindow, type LedgerRow, type MetricKey } from "@piggy/core";
import { z } from "zod";
import { type Context, get, RevenueCatResponseError, urls, withQuery } from "./api.ts";

/**
 * One measure of a chart's data point, in the order RevenueCat gives them,
 * and the metric it fills. Its `unit` is RevenueCat's: `#` a count, `$`
 * money. A chart's later measures that aren't listed are not read: a rate
 * is never kept, because the arithmetic makes each rate from its counts.
 */
interface Measure {
  metric: MetricKey;
  unit: "#" | "$";
}

/**
 * RevenueCat's charts Piggy reads each day, each with the measures it
 * keeps, in order. The measures are named from the Charts & Metrics page
 * (read 2026-10-30), which lists each chart's in a line:
 * - `revenue`: "revenue (gross, net of taxes, or proceeds net of taxes and
 *   commissions) and number of transactions";
 * - `trials_new`: "New trials";
 * - `actives_new`: "New paying subscriptions, including trial conversions,
 *   resubscriptions, and product changes";
 * - `churn`: "Churn rate: active and expired subscriptions per period";
 * - `refund_rate`: "transactions per period, refunds, refund rate".
 */
export const charts = {
  actives: [{ metric: "subs.active", unit: "#" }],
  trials: [{ metric: "subs.active_trials", unit: "#" }],
  mrr: [{ metric: "subs.mrr", unit: "$" }],
  revenue: [{ metric: "subs.revenue", unit: "$" }],
  trials_new: [{ metric: "subs.trials_new", unit: "#" }],
  actives_new: [{ metric: "subs.paid_new", unit: "#" }],
  churn: [
    { metric: "subs.churn_actives", unit: "#" },
    { metric: "subs.churn_expired", unit: "#" },
  ],
  refund_rate: [
    { metric: "subs.transactions", unit: "#" },
    { metric: "subs.refunds", unit: "#" },
  ],
} as const satisfies Record<string, readonly [Measure, ...Measure[]]>;
export type Chart = keyof typeof charts;

/** Every metric the charts fill. */
export const chartMetrics: MetricKey[] = Object.values(charts).flatMap((measures) =>
  measures.map((measure) => measure.metric),
);

/**
 * The charts asked for are the realtime ones (v3), RevenueCat's default:
 * they are the dashboard's own numbers, and its revenue endpoint calls the
 * realtime revenue chart authoritative.
 */
export const REALTIME = "true";

/** The resolution the facts are read at, by its name in a chart's options. */
const DAY = "day";

/** A chart's options: only the resolutions, whose ids are the chart's to give. */
const ChartOptions = z.object({
  resolutions: z.array(z.object({ id: z.string().min(1), display_name: z.string() })),
});

/**
 * A chart's reply: its values, each a data point `[time, measure, …]`, the
 * time in milliseconds since the epoch as everywhere in RevenueCat's API
 * v2; a measure it has no value for is null. `measures` names each one.
 */
const ChartData = z.object({
  values: z.array(z.tuple([z.number()], z.number().nullable())),
  measures: z.array(z.object({ display_name: z.string(), unit: z.string() })).optional(),
});
type ChartData = z.output<typeof ChartData>;

/**
 * The reply's measures, checked against the ones Piggy reads by position:
 * a chart whose measures came in another order fails the import, naming
 * what it gave, rather than writing one count as another. Only a chart
 * with more than one measure can be misread, so only one is checked.
 */
const checkMeasures = (chart: Chart, { measures }: ChartData) => {
  const wanted: readonly Measure[] = charts[chart];
  if (wanted.length === 1 && (measures?.length ?? 1) === 1) return;
  const given = measures ?? [];
  if (wanted.every((measure, i) => given[i]?.unit === measure.unit)) return;
  const named = given.map((m) => `${m.display_name} (${m.unit})`).join(", ") || "none";
  throw new RevenueCatResponseError(
    `RevenueCat's ${chart} chart gives the measures ${named}; Piggy reads ${wanted.map((m) => m.unit).join(", ")} first`,
  );
};

/** The day resolution's id, from the chart's own options: never assumed. */
const dayResolution = async (ctx: Context, chart: Chart): Promise<string> => {
  const url = withQuery(urls.chartOptions(ctx.settings.projectId, chart), { realtime: REALTIME });
  const options = await get(ctx, url, ChartOptions);
  const day = options.resolutions.find((r) => r.display_name === DAY);
  if (!day)
    throw new RevenueCatResponseError(`RevenueCat's ${chart} chart offers no day resolution`);
  return day.id;
};

/** One chart's facts over the window, a day each, in UTC (RevenueCat names no other zone). */
async function* chartFacts(
  ctx: Context,
  chart: Chart,
  window: ImportWindow,
): AsyncIterable<LedgerRow> {
  const url = withQuery(urls.chart(ctx.settings.projectId, chart), {
    realtime: REALTIME,
    resolution: await dayResolution(ctx, chart),
    start_date: window.from,
    end_date: window.until,
    currency: "USD",
  });
  const reply = await get(ctx, url, ChartData);
  checkMeasures(chart, reply);
  for (const [time, ...values] of reply.values) {
    const day = dayOf(new Date(time));
    if (day < window.from || day > window.until) {
      throw new RevenueCatResponseError(
        `RevenueCat's ${chart} chart has a point on ${day}, outside the days asked for (${window.from} to ${window.until})`,
      );
    }
    for (const [i, { metric }] of charts[chart].entries()) {
      const value = values[i];
      // A measure with no value that day is unknown, never 0.
      if (value !== null && value !== undefined) yield { kind: "fact", metric, day, value };
    }
  }
}

/** Every chart's facts over the window. */
export async function* dailyFacts(ctx: Context, window: ImportWindow): AsyncIterable<LedgerRow> {
  for (const chart of Object.keys(charts) as Chart[]) yield* chartFacts(ctx, chart, window);
}
