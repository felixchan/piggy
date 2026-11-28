import {
  type AddsUp,
  addDays,
  type Day,
  Dimension,
  dayOf,
  type MetricKey,
  type MetricUnit,
  metricKeys,
  metrics,
  storefronts,
} from "@piggy/core";
import type { ChartConfig } from "@piggy/ui/components/chart";
import { z } from "zod";
import type { SeriesReply } from "./api.ts";
import { counted, dayLabel, dimensionTitles, number } from "./format.ts";

/** The windows the page offers: the last so many complete days. */
export const windowLengths = ["7", "28", "90"] as const;
export const grains = ["day", "week", "month"] as const;
export const cohortAnchors = ["trial_started", "first_paid"] as const;

/**
 * Each grain's default: the series by day, which draws well over 28 days;
 * the cohorts by week, so a cohort has members enough to read.
 */
export const defaultGrain = { series: "day", cohorts: "week" } as const;

/**
 * The page's state, in its search params, so a picture or a link holds it:
 * a window of the last 7, 28 or 90 complete days (28 by default) or two
 * dates, the series' grain, the sandbox switch, the metric over time and
 * its split, the cohorts' own grain and anchor, and whether the changes
 * are marked on the chart.
 */
export const NumbersSearch = z.object({
  window: z.enum(windowLengths).optional().catch(undefined),
  from: z.iso.date().optional().catch(undefined),
  until: z.iso.date().optional().catch(undefined),
  grain: z.enum(grains).optional().catch(undefined),
  sandbox: z.boolean().optional().catch(undefined),
  metric: z.enum(metricKeys).optional().catch(undefined),
  by: Dimension.optional().catch(undefined),
  cohort: z.enum(cohortAnchors).optional().catch(undefined),
  cohortGrain: z.enum(grains).optional().catch(undefined),
  /** The changes' marks on the chart: shown unless `false`. */
  changes: z.boolean().optional().catch(undefined),
});
export type NumbersSearch = z.infer<typeof NumbersSearch>;

const DEFAULT_LENGTH = 28;

/**
 * The days the page covers, both included: two dates when both are given
 * in order, or else the last so many complete days, ending yesterday.
 */
export const windowOf = (
  search: Pick<NumbersSearch, "window" | "from" | "until">,
  now: Date,
): { from: Day; until: Day } => {
  if (search.from && search.until && search.from <= search.until) {
    return { from: search.from, until: search.until };
  }
  const until = addDays(dayOf(now), -1);
  const length = search.window ? Number(search.window) : DEFAULT_LENGTH;
  return { from: addDays(until, -(length - 1)), until };
};

/** How each rule makes a longer period's value from its days, in words. */
const rules: Record<Exclude<AddsUp, object>, string> = {
  sum: "the sum of its days",
  last: "its last day's",
  mean: "the mean of its days",
};

/**
 * The chart's caption: how a metric's days add up into a week or a month,
 * as the api adds them. By day, it says what a week would be.
 */
export const addsUpCaption = (addsUp: AddsUp, grain: (typeof grains)[number]): string => {
  const period = grain === "month" ? "month" : "week";
  const rule =
    typeof addsUp === "object"
      ? `weighted by ${metrics[addsUp.weightedBy as MetricKey].title.toLowerCase()}`
      : rules[addsUp];
  return `A ${period} is ${rule}.`;
};

/**
 * "App Store Connect has nothing yet for Oct 28 and Oct 29.": the days of
 * the window a source is missing, so a number never hides them. Long runs
 * are shortened to their count.
 */
export const missingSentence = (title: string, missing: readonly Day[]): string | null => {
  if (missing.length === 0) return null;
  if (missing.length > 3) {
    const first = missing[0] as Day;
    const last = missing.at(-1) as Day;
    return `${title} has nothing yet for ${counted(missing.length, "day", "days")} of the window, ${dayLabel(first)} to ${dayLabel(last)} among them.`;
  }
  const days = missing.map(dayLabel);
  const listed = days.length === 1 ? days[0] : `${days.slice(0, -1).join(", ")} and ${days.at(-1)}`;
  return `${title} has nothing yet for ${listed}.`;
};

const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });
const oneDecimal = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

/** An amount of money in a currency: 844.41 in USD is $844.41. */
export const asMoney = (value: number, currency: string): string =>
  new Intl.NumberFormat("en", { style: "currency", currency }).format(value);

/** A metric's value in its own unit; money in the project's currency. */
export const valueIn: Record<MetricUnit, (value: number, currency: string) => string> = {
  count: (value) => number(Math.round(value)),
  money: asMoney,
  ratio: (value) => percent.format(value),
  seconds: (value) => `${oneDecimal.format(value)} s`,
  position: (value) => oneDecimal.format(value),
};

export const asPercent = (value: number): string => percent.format(value);

/** The metric picker's groups: each metric under its source, by its key's prefix. */
export const metricGroups = [
  { prefix: "store.", title: "Store" },
  { prefix: "subs.", title: "Subscriptions" },
  { prefix: "web.", title: "Web" },
].map((group) => ({
  ...group,
  metrics: metricKeys.filter((key) => key.startsWith(group.prefix)),
}));

/**
 * How strongly a cohort cell is shaded, by the share subscribed: five
 * steps of the accent, the theme's own colour.
 */
export const shades = [
  { below: 0.2, className: "bg-primary/5" },
  { below: 0.4, className: "bg-primary/15" },
  { below: 0.6, className: "bg-primary/25" },
  { below: 0.8, className: "bg-primary/40" },
  { below: Number.POSITIVE_INFINITY, className: "bg-primary/55" },
] as const;

export const shadeOf = (share: number): string =>
  (shades.find((shade) => share < shade.below) ?? shades[4]).className;

/** How many lines a split draws before the rest become "other". */
export const TOP_LINES = 5;

/** The five series colours, in order, and the muted one of "other". */
const colours = ["1", "2", "3", "4", "5"].map((n) => `var(--series-${n})`);
const otherColour = "var(--muted-foreground)";

/** A line's name: a country by its name, any other value as it is, the unsplit line by its metric. */
const lineName = (metric: MetricKey, by: Dimension | null, key: string | null): string => {
  if (by === null) return metrics[metric].title;
  if (key === null) return `No ${dimensionTitles[by].toLowerCase()}`;
  if (by !== "country") return key;
  // A source may write a country in either case, or one no storefront has: then as it is.
  return storefronts.find((s) => s.code === key.toLowerCase())?.name ?? key;
};

/**
 * The reply's lines as the chart's rows: one row per period, one column per
 * line (`s0`… and `other`), and the config that names and colours each.
 */
export const chartOf = (
  series: SeriesReply,
): { rows: Record<string, number | null | Day>[]; config: ChartConfig } => {
  const config: ChartConfig = {};
  const byPeriod = new Map<Day, Record<string, number | null | Day>>();
  let coloured = 0;
  for (const line of series.lines) {
    const key = line.other ? "other" : `s${coloured}`;
    config[key] = line.other
      ? { label: "Other", color: otherColour }
      : {
          label: lineName(series.metric, series.by, line.key),
          color: colours[coloured % colours.length] ?? otherColour,
        };
    if (!line.other) coloured += 1;
    for (const point of line.points) {
      const row = byPeriod.get(point.period) ?? { period: point.period };
      row[key] = point.value;
      byPeriod.set(point.period, row);
    }
  }
  const rows = [...byPeriod.values()].sort((a, b) =>
    String(a.period) < String(b.period) ? -1 : 1,
  );
  return { rows, config };
};
