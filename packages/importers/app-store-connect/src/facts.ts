import { Day, type Dimension, type Dims, type MetricKey, metrics } from "@piggy/core";
import { type DimColumn, dimColumns, nameOf, type Report, type Rule } from "./reports.ts";
import { ReportUnreadable, type Row } from "./table.ts";

/** A number one report says for a day: a fact before it is a ledger row. */
export interface ReportedFact {
  metric: MetricKey;
  day: Day;
  dims: Dims;
  value: number;
}

/** One instance's facts, by day, each day's added up by metric and dims. */
export type FactsByDay = Map<Day, Map<string, ReportedFact>>;

const DATE = "Date";

/** Apple's report values are not case-sensitive (its documentation's words). */
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** An empty cell; Apple's glossaries also name `null` as a value for what is unknown. */
const absent = (cell: string) => cell === "" || same(cell, "null");

/** Where a dim is read; every dim of the store's metrics has a column (the tests say so). */
export const dimColumnOf = (dim: Dimension): DimColumn => {
  const found = dimColumns[dim];
  if (!found) throw new Error(`no report column carries the dim "${dim}"`);
  return found;
};

/** The columns a report must carry: its day, and each rule's count, filter and dims. */
export const columnsOf = (report: Report): string[] => [
  ...new Set([
    DATE,
    ...report.rules.flatMap((rule) => [
      rule.count,
      ...(rule.where ? [rule.where.column] : []),
      ...metrics[rule.metric].dims.map((dim) => dimColumnOf(dim).column),
    ]),
  ]),
];

/**
 * A row's dims for a rule's metric, read from the columns the registry's
 * dims name; `undefined` when the row lacks one its metric can't go without.
 */
const dimsOf = (rule: Rule, row: Row): Dims | undefined => {
  const dims: Dims = {};
  for (const dim of metrics[rule.metric].dims) {
    const { column, value, absent: whenAbsent } = dimColumnOf(dim);
    const cell = row[column] ?? "";
    if (!absent(cell)) dims[dim] = value(cell);
    else if (whenAbsent === "skip") return undefined;
  }
  return dims;
};

/** A report's date as the analytics reports write it: `2026-10-27`. */
export const isoDate = (cell: string): string => cell;

const US_DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
/** A date as Sales and Trends has long written it: `10/27/2026`. */
export const usDate = (cell: string): string => cell.replace(US_DATE, "$3-$1-$2");

const dayOfRow = (report: Report, row: Row): Day => {
  const cell = row[DATE] ?? "";
  const day = (report.dates ?? [isoDate])
    .map((format) => Day.safeParse(format(cell)))
    .find((parsed) => parsed.success)?.data;
  if (day === undefined) throw new ReportUnreadable(`${nameOf(report)}: "${cell}" is not a date`);
  return day;
};

const numberOf = (report: Report, rule: Rule, row: Row): number => {
  const value = Number(row[rule.count]);
  if (row[rule.count] === "" || !Number.isFinite(value)) {
    throw new ReportUnreadable(
      `${nameOf(report)}: "${row[rule.count]}" in ${rule.count} is not a number`,
    );
  }
  return value;
};

/**
 * One instance's rows of a report, as facts: each rule takes the rows its
 * filter names, and the rows that land on the same day, metric and dims add
 * up (they differed only in what Piggy doesn't keep, such as the device).
 */
export const factsOf = (report: Report, rows: readonly Row[]): FactsByDay => {
  const byDay: FactsByDay = new Map();
  for (const row of rows) {
    const day = dayOfRow(report, row);
    for (const rule of report.rules) {
      if (rule.where && !same(row[rule.where.column] ?? "", rule.where.value)) continue;
      const dims = dimsOf(rule, row);
      if (!dims) continue;
      const value = numberOf(report, rule, row);
      const facts = byDay.get(day) ?? new Map<string, ReportedFact>();
      byDay.set(day, facts);
      const key = `${rule.metric}|${JSON.stringify(dims)}`;
      const fact = facts.get(key) ?? { metric: rule.metric, day, dims, value: 0 };
      facts.set(key, { ...fact, value: fact.value + value });
    }
  }
  return byDay;
};

/**
 * Apple's rule for a report's instances: a day's rows in a later instance
 * replace that day's rows in an earlier one, and are never added to them
 * ("Data Completeness and Corrections"). Given in processing order, oldest
 * first, the latest instance holding each day wins it.
 */
export const latestByDay = (instances: readonly FactsByDay[]): FactsByDay => {
  const latest: FactsByDay = new Map();
  for (const instance of instances) {
    for (const [day, facts] of instance) latest.set(day, facts);
  }
  return latest;
};
