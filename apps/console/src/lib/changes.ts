import {
  type ChangeKind,
  type Day,
  type Dimension,
  type ExperimentRate,
  monthOf,
  storefronts,
  weekOf,
} from "@piggy/core";
import type { ChangeInfo, Comparison } from "./api.ts";
import { counted, dayLabel, dimensionTitles, signed } from "./format.ts";

export const kindTitles: Record<ChangeKind, string> = {
  listing: "Listing",
  price: "Price",
  release: "Release",
  campaign: "Campaign",
  post: "Post",
  other: "Other",
};

/** Each rate as the form asks it, in words. */
export const rateTitles: Record<ExperimentRate, string> = {
  page_views: "Page views from impressions",
  downloads: "Downloads from page views",
  trials: "Trials from downloads",
  paid: "Paid from trials",
};

type Verdict = Comparison["verdict"];

/** Each verdict's badge: its words, and how it stands out. */
export const verdictBadges: Record<
  Verdict,
  { label: string; variant: "default" | "destructive" | "outline" }
> = {
  higher: { label: "Higher", variant: "default" },
  lower: { label: "Lower", variant: "destructive" },
  "can't tell yet": { label: "Can't tell yet", variant: "outline" },
};

/** Why a result reads as it does, one sentence for each row of the verdict table. */
export const reasonSentences: Record<
  Comparison["reason"],
  (result: Comparison, minReadable: number) => string
> = {
  unknown: () => "The ledger doesn't hold both steps of this rate for these days.",
  "too few": (_, minReadable) =>
    `A side has fewer than ${minReadable} in its denominator: too few to read.`,
  filling: ({ after }) =>
    `The after side has ${counted(after.daysWithData, "day", "days")} of its ${after.days} so far.`,
  "crosses zero": () =>
    "The interval runs from below zero to above it: the rate may not have moved at all.",
  higher: () => "The whole interval is above zero.",
  lower: () => "The whole interval is below zero.",
};

/** "+20.0 points": a difference of two rates, in percentage points. */
export const points = (difference: number): string => `${signed(difference * 100, 1)} points`;

/** "+9.3 to +30.1 points": an interval of a difference, in percentage points. */
export const pointsRange = ({ low, high }: { low: number; high: number }): string =>
  `${signed(low * 100, 1)} to ${points(high)}`;

/** "Oct 1 – Oct 14": one side's days. */
export const span = ({ from, until }: { from: Day; until: Day }): string =>
  `${dayLabel(from)} – ${dayLabel(until)}`;

/** "Version 2.1 (Oct 5, before)": another change inside the days, and where it falls. */
export const overlapLine = (others: Comparison["others"]): string | null =>
  others.length === 0
    ? null
    : `Also inside these days: ${others
        .map((other) => `${other.title} (${dayLabel(other.day)}, ${other.during})`)
        .join("; ")}.`;

/** What a filter's value looks like, for the form's placeholder. */
export const filterPlaceholders: Partial<Record<Dimension, string>> = {
  country: "au",
  campaign: "city-sydney",
  sourceType: "App Store search",
};

/** How a filter's value is written, where it is a code: a country by its name. */
const valueTitles: Partial<Record<Dimension, (value: string) => string>> = {
  country: (value) => storefronts.find((s) => s.code === value.toLowerCase())?.name ?? value,
};

/** "Only country Australia.", "Only campaign city-sydney.": what a result was read in. */
export const filterLine = (filter: Comparison["filter"]): string | null =>
  filter === null
    ? null
    : `Only ${dimensionTitles[filter.dim].toLowerCase()} ${(valueTitles[filter.dim] ?? String)(filter.value)}.`;

/** The first day of the period a day falls in, as the series groups it. */
const periodStart: Record<"day" | "week" | "month", (day: Day) => Day> = {
  day: (day) => day,
  week: weekOf,
  month: monthOf,
};

/**
 * The chart's marks: one per period that holds a change, with every title
 * on it ("Oct 15 · New screenshots"), only where the chart has that period.
 */
export const marksOf = (
  changes: readonly Pick<ChangeInfo, "day" | "title">[],
  grain: keyof typeof periodStart,
  periods: readonly Day[],
): { period: Day; titles: string }[] => {
  const shown = new Set(periods);
  const byPeriod = new Map<Day, string[]>();
  for (const change of [...changes].sort((a, b) => (a.day < b.day ? -1 : 1))) {
    const period = periodStart[grain](change.day);
    if (!shown.has(period)) continue;
    byPeriod.set(period, [
      ...(byPeriod.get(period) ?? []),
      `${dayLabel(change.day)} · ${change.title}`,
    ]);
  }
  return [...byPeriod].map(([period, titles]) => ({ period, titles: titles.join("\n") }));
};
