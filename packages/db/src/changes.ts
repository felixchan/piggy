import type { NewChange, NewExperiment, RecordedChange } from "@piggy/core";
import { and, asc, desc, eq } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import { change, experiment } from "./schema/index.ts";

export type Change = typeof change.$inferSelect;
export type Experiment = typeof experiment.$inferSelect;

/** What a removal came to: removed, refused while experiments point at it, or not found. */
export type Removal<T> = { removed: T } | { refused: "experiments" } | { missing: true };

/** Whether a statement was refused by one of the database's own constraints. */
const refusedBy = (error: unknown, constraint: string): boolean =>
  (error as { cause?: { constraint?: unknown } } | null)?.cause?.constraint === constraint;

/** A project's changes, newest first. */
export const list = (db: Database, projectId: string): Promise<Change[]> =>
  db
    .select()
    .from(change)
    .where(eq(change.projectId, projectId))
    .orderBy(desc(change.day), desc(change.createdAt), desc(change.id));

export const get = async (
  db: Database,
  projectId: string,
  id: string,
): Promise<Change | undefined> =>
  (
    await db
      .select()
      .from(change)
      .where(and(eq(change.projectId, projectId), eq(change.id, id)))
      .limit(1)
  )[0];

/**
 * Records a change: by hand, or by one of Piggy's own sources inside the
 * transaction of what it records (`changeSources`).
 */
export const record = async (
  db: Database | Transaction,
  projectId: string,
  values: RecordedChange,
): Promise<Change> =>
  one(
    await db
      .insert(change)
      .values({ projectId, ...values })
      .returning(),
  );

/** A change added by hand: it points at nothing. */
export const create = (db: Database, projectId: string, values: NewChange): Promise<Change> =>
  record(db, projectId, { ...values, ref: null });

/** Removes one of a project's changes; the database refuses while an experiment points at it. */
export const remove = async (
  db: Database,
  projectId: string,
  id: string,
): Promise<Removal<Change>> => {
  try {
    const [removed] = await db
      .delete(change)
      .where(and(eq(change.projectId, projectId), eq(change.id, id)))
      .returning();
    return removed ? { removed } : { missing: true };
  } catch (error) {
    if (refusedBy(error, "experiment_change_fk")) return { refused: "experiments" };
    throw error;
  }
};

/** A project's experiments, oldest first: each change's in the order they were asked. */
export const experiments = (db: Database, projectId: string): Promise<Experiment[]> =>
  db
    .select()
    .from(experiment)
    .where(eq(experiment.projectId, projectId))
    .orderBy(asc(experiment.createdAt), asc(experiment.id));

/** A question asked of one of the project's changes; another project's change is out of reach. */
export const addExperiment = async (
  db: Database,
  projectId: string,
  changeId: string,
  values: NewExperiment,
): Promise<Experiment> =>
  one(
    await db
      .insert(experiment)
      .values({ projectId, changeId, ...values, filter: values.filter ?? null })
      .returning(),
  );

export const removeExperiment = async (
  db: Database,
  projectId: string,
  id: string,
): Promise<Experiment | undefined> =>
  (
    await db
      .delete(experiment)
      .where(and(eq(experiment.projectId, projectId), eq(experiment.id, id)))
      .returning()
  )[0];
