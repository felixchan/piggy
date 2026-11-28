import {
  canonicalJson,
  type Day,
  type Dimension,
  type Dims,
  type Fact,
  type MetricKey,
  type MetricUnit,
  metrics,
  monthOf,
  weekOf,
} from "@piggy/core";

/** What the arithmetic reads of a fact. */
export type FactLike = Pick<Fact, "metric" | "day" | "dims" | "value">;

/** One fact's share of a total: its value and, for a weighted metric, its weight. */
interface Cell {
  day: Day;
  value: number;
  weight: number;
}

const byDay = (cells: readonly Cell[]): number[] => {
  const days = new Map<Day, number>();
  for (const cell of cells) days.set(cell.day, (days.get(cell.day) ?? 0) + cell.value);
  return [...days.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, total]) => total);
};

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Each rule of the registry's `addsUp`, over the cells of one total. Never called with none. */
const rules = {
  sum: (cells: readonly Cell[]) => sum(cells.map((c) => c.value)),
  last: (cells: readonly Cell[]) => byDay(cells).at(-1) ?? null,
  mean: (cells: readonly Cell[]) => {
    const days = byDay(cells);
    return sum(days) / days.length;
  },
  weighted: (cells: readonly Cell[]) => {
    const weight = sum(cells.map((c) => c.weight));
    return weight === 0 ? null : sum(cells.map((c) => c.value * c.weight)) / weight;
  },
} satisfies Record<string, (cells: readonly Cell[]) => number | null>;

const ruleOf = (metric: MetricKey) => {
  const { addsUp } = metrics[metric];
  return typeof addsUp === "object" ? rules.weighted : rules[addsUp];
};

const placeOf = (fact: FactLike) => `${fact.day}|${canonicalJson(fact.dims)}`;

/**
 * A metric's facts as cells. A weighted metric's fact takes its weight from
 * the weighing metric's fact of the same day and dims; with none, it weighs
 * nothing.
 */
const cellsOf = (facts: readonly FactLike[], metric: MetricKey): (Cell & { dims: Dims })[] => {
  const { addsUp } = metrics[metric];
  const weights = new Map<string, number>();
  if (typeof addsUp === "object") {
    for (const fact of facts) {
      if (fact.metric === addsUp.weightedBy) weights.set(placeOf(fact), fact.value);
    }
  }
  return facts
    .filter((fact) => fact.metric === metric)
    .map((fact) => ({
      day: fact.day,
      dims: fact.dims,
      value: fact.value,
      weight: typeof addsUp === "object" ? (weights.get(placeOf(fact)) ?? 0) : 1,
    }));
};

const matches = (dims: Dims, where: Dims | undefined) =>
  Object.entries(where ?? {}).every(([dim, value]) => dims[dim as Dimension] === value);

/** The metrics a metric's arithmetic reads: itself, and what weighs it. */
export const metricsRead = (metric: MetricKey): MetricKey[] => {
  const { addsUp } = metrics[metric];
  return typeof addsUp === "object" ? [metric, addsUp.weightedBy] : [metric];
};

/**
 * A metric's total over every fact given, added up by its own rule; null
 * when there is none, so a step a source doesn't report is unknown, never 0.
 * A day's facts are taken to split it: their dims never overlap.
 */
export const total = (
  facts: readonly FactLike[],
  metric: MetricKey,
  where?: Dims,
): number | null => {
  const cells = cellsOf(facts, metric).filter((cell) => matches(cell.dims, where));
  return cells.length === 0 ? null : ruleOf(metric)(cells);
};

export const grains = ["day", "week", "month"] as const;
export type Grain = (typeof grains)[number];

/** The first day of the period a day falls in. Weeks start on Monday. */
export const periodOf: Record<Grain, (day: Day) => Day> = {
  day: (day) => day,
  week: weekOf,
  month: monthOf,
};

export interface SeriesOptions {
  grain: Grain;
  /** Split into one line per value of this dimension. */
  by?: Dimension;
  /** Only the facts whose dims carry these values. */
  where?: Dims;
  /** With `by`: only the largest this many lines, and one "other" line for the rest. */
  top?: number;
}

export interface SeriesPoint {
  /** The period's first day. */
  period: Day;
  value: number | null;
}

export interface SeriesLine {
  /** The `by` dimension's value; null for the one line of an unsplit series, or facts without it. */
  key: string | null;
  /** The line of every value past the top ones, added up by the metric's own rule. */
  other?: true;
  points: SeriesPoint[];
}

export interface Series {
  metric: MetricKey;
  unit: MetricUnit;
  grain: Grain;
  by: Dimension | null;
  lines: SeriesLine[];
}

const ascending = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * How large a line is, to pick the top ones: its whole total by the
 * metric's own rule, or for a weighted metric, its weight (a position's
 * impressions).
 */
const sizeOf = (metric: MetricKey, cells: readonly Cell[]): number =>
  typeof metrics[metric].addsUp === "object"
    ? sum(cells.map((c) => c.weight))
    : (ruleOf(metric)(cells) ?? 0);

/**
 * A metric by day, week or month, each period added up by the metric's own
 * rule, optionally one line per value of a dimension. Only periods with
 * facts appear. With `top`, the largest lines are kept and the rest are
 * one "other" line, made from their facts by the same rule, never by
 * adding the lines' values.
 */
export const series = (
  facts: readonly FactLike[],
  metric: MetricKey,
  { grain, by, where, top }: SeriesOptions,
): Series => {
  const rule = ruleOf(metric);
  const groups = new Map<string | null, Cell[]>();
  for (const cell of cellsOf(facts, metric)) {
    if (!matches(cell.dims, where)) continue;
    const key = by === undefined ? null : (cell.dims[by] ?? null);
    groups.set(key, [...(groups.get(key) ?? []), cell]);
  }
  const lineOf = (cells: readonly Cell[]): SeriesPoint[] => {
    const periods = new Map<Day, Cell[]>();
    for (const cell of cells) {
      const period = periodOf[grain](cell.day);
      periods.set(period, [...(periods.get(period) ?? []), cell]);
    }
    return [...periods.entries()]
      .sort(([a], [b]) => ascending(a, b))
      .map(([period, own]) => ({ period, value: rule(own) }));
  };
  const all = [...groups.entries()].sort(([a], [b]) => ascending(a ?? "", b ?? ""));
  const kept =
    top === undefined || by === undefined || all.length <= top
      ? all
      : [...all].sort(([, a], [, b]) => sizeOf(metric, b) - sizeOf(metric, a)).slice(0, top);
  const rest = all.filter((group) => !kept.includes(group)).flatMap(([, cells]) => cells);
  const lines: SeriesLine[] = kept.map(([key, cells]) => ({ key, points: lineOf(cells) }));
  if (rest.length > 0) lines.push({ key: null, other: true, points: lineOf(rest) });
  return { metric, unit: metrics[metric].unit, grain, by: by ?? null, lines };
};
