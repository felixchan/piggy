import { addDays } from "@piggy/core";
import { type Change, changes, type Experiment, ledger } from "@piggy/db";
import { type Comparison, compare, compareMetrics, windowsOf } from "@piggy/metrics";
import type { Services } from "../services.ts";

/** A change, its experiments beneath it, each with its result. */
export type ChangeWithExperiments = Change & {
  experiments: (Experiment & { result: Comparison })[];
};

/**
 * A project's changes, newest first, each experiment's result computed from
 * the ledger over every experiment's days at once, never stored. The
 * Changes page and the door's `changes.list` both read it.
 */
export const changesOf = async (
  { db, imports }: Pick<Services, "db" | "imports">,
  projectId: string,
): Promise<ChangeWithExperiments[]> => {
  const [all, asked] = await Promise.all([
    changes.list(db, projectId),
    changes.experiments(db, projectId),
  ]);
  const byId = new Map(all.map((change) => [change.id, change]));
  const experiments = asked.flatMap((experiment) => {
    const change = byId.get(experiment.changeId);
    return change ? [{ ...experiment, change }] : [];
  });
  const spans = experiments.map(windowsOf);
  const from = spans.map((w) => w.before.from).sort()[0];
  const until = spans
    .map((w) => w.after.until)
    .sort()
    .at(-1);
  const [facts, events, sources] =
    from === undefined || until === undefined
      ? [[], [], []]
      : await Promise.all([
          ledger.facts(db, projectId, { from, until, metrics: compareMetrics }),
          ledger.events(db, projectId, { until: new Date(`${addDays(until, 1)}T00:00:00Z`) }),
          imports.ledgerSources(projectId),
        ]);
  return all.map((change) => ({
    ...change,
    experiments: experiments
      .filter((experiment) => experiment.changeId === change.id)
      .map(({ change: _, ...experiment }) => ({
        ...experiment,
        result: compare(facts, events, { ...experiment, change }, { sources, changes: all }),
      })),
  }));
};
