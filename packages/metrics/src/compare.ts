import {
  addDays,
  type ChangeKind,
  type Day,
  type Dimension,
  dimensions,
  type ExperimentFilter,
  type ExperimentRate,
  eachDay,
  type LedgerSource,
  type MetricKey,
  metricIn,
  type SubscriberEvent,
  splits,
} from "@piggy/core";
import type { DefinitionKey } from "./definitions.ts";
import { type Basis, type FunnelStepKey, funnel, funnelMetrics, funnelSteps } from "./funnel.ts";
import { type Interval, newcombe } from "./interval.ts";
import type { Ratio } from "./ratio.ts";
import type { FactLike } from "./series.ts";
import { sightOf } from "./sight.ts";
import { eventNeeds } from "./summary.ts";

/** Each rate an experiment can ask about: the funnel step it turns into, and its definition. */
export const experimentRateRows = {
  page_views: { step: "page_views", definition: "rate.page_views" },
  downloads: { step: "downloads", definition: "rate.downloads" },
  trials: { step: "trials", definition: "rate.trials" },
  paid: { step: "paid", definition: "rate.paid" },
} as const satisfies Record<ExperimentRate, { step: FunnelStepKey; definition: DefinitionKey }>;

/** The one sentence beside every result. */
export const CAVEAT =
  "Before and after isn't a controlled test: anything else that changed in these weeks, the season included, moves this rate too.";

/** What a comparison reads of a change. */
export interface ChangeLike {
  id: string;
  day: Day;
  kind: ChangeKind;
  title: string;
}

/** What a comparison reads of an experiment: its rate, its windows, and the change it asks of. */
export interface ExperimentLike {
  rate: ExperimentRate;
  days: number;
  settle: number;
  filter: ExperimentFilter | null;
  change: ChangeLike;
}

/** The days of each part of an experiment, both ends included. */
export interface Windows {
  /** `days` before the change's day. */
  before: { from: Day; until: Day };
  /** The change's day and the days after it left out while the store picks it up; null when none. */
  settle: { from: Day; until: Day } | null;
  /** `days` once the settle days have passed. */
  after: { from: Day; until: Day };
}

export const windowsOf = ({ change, days, settle }: Omit<ExperimentLike, "rate" | "filter">) => {
  const windows: Windows = {
    before: { from: addDays(change.day, -days), until: addDays(change.day, -1) },
    settle: settle === 0 ? null : { from: change.day, until: addDays(change.day, settle - 1) },
    after: { from: addDays(change.day, settle), until: addDays(change.day, settle + days - 1) },
  };
  return windows;
};

/** The steps a rate reads: the one before it, and its own. */
const stepsOf = (rate: ExperimentRate) => {
  const index = funnelSteps.findIndex((step) => step.key === experimentRateRows[rate].step);
  return [funnelSteps[index - 1], funnelSteps[index]].flatMap((step) => (step ? [step] : []));
};

/** The metric a step's day is counted by: a store step's own, a subscriber step's chart. */
const dailyMetric = (step: (typeof funnelSteps)[number]): MetricKey =>
  "metric" in step ? step.metric : step.charted;

/**
 * The dimensions a rate can be read in one value of: those both its steps
 * are reported by, as themselves or as a split (the store's by campaign). A
 * subscriber's events carry a country, the one dimension their charts carry.
 */
export const filtersOf = (rate: ExperimentRate): Dimension[] =>
  dimensions.filter((dim) =>
    stepsOf(rate).every((step) => metricIn(dailyMetric(step), dim) !== undefined),
  );

/** Every metric a comparison may read: the funnel's, and their splits. */
export const compareMetrics: MetricKey[] = funnelMetrics.flatMap((metric) => [
  metric,
  ...Object.values(splits).flatMap((table) => table?.[metric] ?? []),
]);

const same = (a: string | null | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

/**
 * The ledger in one dimension's value: each funnel metric read where it is
 * reported in that value, itself or its split, under its own name; the
 * events of that country. A source may write a value in either case.
 */
const narrowed = (
  facts: readonly FactLike[],
  events: readonly SubscriberEvent[],
  { dim, value }: ExperimentFilter,
) => {
  const read = new Map(
    funnelMetrics.flatMap((metric) => {
      const own = metricIn(metric, dim);
      return own ? [[own, metric] as const] : [];
    }),
  );
  return {
    facts: facts.flatMap((fact) => {
      const metric = read.get(fact.metric);
      return metric && same(fact.dims[dim], value) ? [{ ...fact, metric }] : [];
    }),
    events: dim === "country" ? events.filter((event) => same(event.country, value)) : [],
  };
};

/** One side of a comparison: its days, how many have data, and its rate. */
export interface Side {
  from: Day;
  until: Day;
  days: number;
  /** The days the ledger holds both steps' counts for. */
  daysWithData: number;
  /** Null when a step is unknown. */
  rate: Ratio | null;
}

export const verdicts = ["higher", "lower", "can't tell yet"] as const;
export type Verdict = (typeof verdicts)[number];

interface Reading {
  before: Side;
  after: Side;
  interval: Interval | null;
}

/**
 * The verdict, from a table, the first row that holds: can't tell while a
 * side is unknown or under 30, while the "after" window fills, or while
 * the interval crosses zero; higher or lower only when it lies wholly on
 * one side of it.
 */
export const verdictRows = [
  { reason: "unknown", verdict: "can't tell yet", when: (r: Reading) => r.interval === null },
  {
    reason: "too few",
    verdict: "can't tell yet",
    when: (r: Reading) => Boolean(r.before.rate?.tooFew || r.after.rate?.tooFew),
  },
  {
    reason: "filling",
    verdict: "can't tell yet",
    when: (r: Reading) => r.after.daysWithData < r.after.days,
  },
  {
    reason: "crosses zero",
    verdict: "can't tell yet",
    when: (r: Reading) => r.interval !== null && r.interval.low <= 0 && r.interval.high >= 0,
  },
  { reason: "higher", verdict: "higher", when: (r: Reading) => (r.interval?.low ?? 0) > 0 },
  { reason: "lower", verdict: "lower", when: (r: Reading) => (r.interval?.high ?? 0) < 0 },
] as const satisfies readonly { reason: string; verdict: Verdict; when: (r: Reading) => boolean }[];
export type VerdictReason = (typeof verdictRows)[number]["reason"];

/** Another change inside the experiment's days, and which part it falls in. */
export interface Overlap extends ChangeLike {
  during: keyof Windows;
}

export interface Comparison extends Reading {
  rate: ExperimentRate;
  filter: ExperimentFilter | null;
  /** How the rate's subscriber step was counted, the same on both sides. */
  basis: Basis;
  settle: Windows["settle"];
  /** After's rate less before's; null when a side is unknown. */
  difference: number | null;
  /** The difference's 95% interval (Newcombe's hybrid score method). */
  interval: Interval | null;
  verdict: Verdict;
  reason: VerdictReason;
  /** The other changes inside its days, oldest first: each moves the rate too. */
  others: Overlap[];
  caveat: string;
}

export interface CompareContext {
  /** What each source declares, and whether it has imported. */
  sources: readonly LedgerSource[];
  /** The project's changes; the experiment's own is left out of `others`. */
  changes: readonly ChangeLike[];
}

/** After's rate less before's, or null when either is unknown. */
const differenceOf = (before: Ratio | null, after: Ratio | null): number | null => {
  const [from, to] = [before?.value ?? null, after?.value ?? null];
  return from === null || to === null ? null : to - from;
};

const startOf = (day: Day) => new Date(`${day}T00:00:00Z`);
const within = (day: Day, span: { from: Day; until: Day }) => span.from <= day && day <= span.until;

/**
 * Did the change move the rate it should? The rate over `days` before the
 * change's day against the same many days after it, once `settle` days have
 * passed; each side as a fraction, the difference with its 95% interval,
 * and the verdict from `verdictRows`. Computed from the ledger, never
 * stored. Before and after is not a controlled test, and the result says
 * so (`caveat`), naming any other change inside its days.
 */
export const compare = (
  facts: readonly FactLike[],
  events: readonly SubscriberEvent[],
  experiment: ExperimentLike,
  { sources, changes }: CompareContext,
): Comparison => {
  const { rate, filter, change } = experiment;
  const windows = windowsOf(experiment);
  const readable = filter === null || filtersOf(rate).includes(filter.dim);
  const ledger = filter === null ? { facts, events } : narrowed(facts, events, filter);
  // Both sides count subscribers one way: by the events only if the ledger holds them from day one.
  const sight = sightOf(sources, events);
  const subscribers = sight.holds(eventNeeds.trials, startOf(windows.before.from))
    ? "events"
    : "charts";
  const [from, to] = stepsOf(rate).map(dailyMetric);
  const counted = (metric: MetricKey | undefined, day: Day) =>
    ledger.facts.some((fact) => fact.metric === metric && fact.day === day);
  const sideOf = (span: { from: Day; until: Day }) => {
    const steps = funnel(ledger.facts, ledger.events, span, { subscribers });
    const step = steps.find((s) => s.key === experimentRateRows[rate].step);
    const days = eachDay(span.from, span.until);
    const side: Side = {
      ...span,
      days: days.length,
      daysWithData: days.filter((day) => counted(from, day) && counted(to, day)).length,
      rate: readable ? (step?.fromPrevious ?? null) : null,
    };
    return { side, basis: step?.basis ?? "facts" };
  };
  const before = sideOf(windows.before);
  const after = sideOf(windows.after);
  const interval =
    before.side.rate && after.side.rate ? newcombe(after.side.rate, before.side.rate) : null;
  const reading: Reading = { before: before.side, after: after.side, interval };
  const verdict = verdictRows.find((row) => row.when(reading)) ?? verdictRows[0];
  const parts = Object.entries(windows) as [keyof Windows, Windows[keyof Windows]][];
  return {
    ...reading,
    rate,
    filter,
    basis: after.basis,
    settle: windows.settle,
    difference: differenceOf(before.side.rate, after.side.rate),
    verdict: verdict.verdict,
    reason: verdict.reason,
    others: changes
      .filter((other) => other.id !== change.id)
      .flatMap((other) => {
        const part = parts.find(([, span]) => span !== null && within(other.day, span));
        const { id, day, kind, title } = other;
        return part ? [{ id, day, kind, title, during: part[0] }] : [];
      })
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)),
    caveat: CAVEAT,
  };
};
