import {
  addDays,
  addMonths,
  currencyOf,
  type Day,
  DayRange,
  dayOf,
  eachDay,
  type LedgerSource,
} from "@piggy/core";
import { type Database, imports as importRows, ledger, type Project } from "@piggy/db";
import { cohortAnchorKeys, cohortGrains, summary, summaryMetrics } from "@piggy/metrics";
import { z } from "zod";
import type { Services } from "../services.ts";

/** A summary's window and how its cohorts are cut: the Numbers page's question. */
export const SummaryQuery = z.intersection(
  DayRange,
  z.object({
    /** The cohorts' grain and anchor. */
    grain: z.enum(cohortGrains).default("week"),
    cohort: z.enum(cohortAnchorKeys).default("trial_started"),
    /** Counts sandbox events too: `true`. */
    sandbox: z.stringbool().default(false),
  }),
);
export type SummaryQuery = z.infer<typeof SummaryQuery>;

/** The moment a window's last day ends, or now if that is still to come. */
const endOf = (until: Day): Date => {
  const end = new Date(`${addDays(until, 1)}T00:00:00Z`);
  const now = new Date();
  return end < now ? end : now;
};

/**
 * Where each source stands for a window: its latest import that succeeded,
 * the last day the ledger has from it, and the window's days it has
 * nothing for. A source never imported has no days to miss.
 */
const freshnessOf = async (
  db: Database,
  projectId: string,
  sources: readonly LedgerSource[],
  window: { from: Day; until: Day },
) => {
  const [latest, lastDays, days] = await Promise.all([
    importRows.latestSucceededBySource(db, projectId),
    ledger.lastDayBySource(db, projectId),
    ledger.daysBySource(db, projectId, window),
  ]);
  const windowDays = eachDay(window.from, window.until);
  return sources.map(({ source, title, imported }) => {
    const last = latest.find((row) => row.source === source);
    const had = new Set(days.filter((row) => row.source === source).map((row) => row.day));
    return {
      source,
      title,
      lastImport: last
        ? {
            finishedAt: last.finishedAt,
            windowFrom: last.windowFrom,
            windowUntil: last.windowUntil,
          }
        : null,
      through: lastDays.find((row) => row.source === source)?.day ?? null,
      missing: imported ? windowDays.filter((day) => !had.has(day)) : [],
    };
  });
};

/**
 * A project's numbers for a window: `@piggy/metrics`' `summary` over the
 * ledger, computed here and never stored, and each source's freshness. The
 * Numbers page and the door's `numbers.read` both read it.
 */
export const numbersOf = async (
  { db, imports }: Pick<Services, "db" | "imports">,
  project: Pick<Project, "id" | "context">,
  { from, until, grain, cohort, sandbox }: SummaryQuery,
) => {
  const asOf = endOf(until);
  // Subscriptions at the window's end reach back a month before it.
  const monthAgo = dayOf(addMonths(asOf, -1));
  const [facts, events, sources] = await Promise.all([
    ledger.facts(db, project.id, {
      from: [monthAgo, from].sort()[0] ?? from,
      until,
      metrics: summaryMetrics,
    }),
    ledger.events(db, project.id, { until: asOf }),
    imports.ledgerSources(project.id),
  ]);
  const window = { from, until };
  return {
    ...summary({
      facts,
      events,
      sources,
      window,
      asOf,
      cohorts: { grain, from: cohort },
      includeSandbox: sandbox,
    }),
    freshness: await freshnessOf(db, project.id, sources, window),
    /** The currency its money is in: the project's. */
    currency: currencyOf(project.context),
  };
};
