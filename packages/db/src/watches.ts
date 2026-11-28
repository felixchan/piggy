import type { WatchPatch } from "@piggy/core";
import { and, asc, desc, eq, getTableColumns, inArray, max } from "drizzle-orm";
import { type Database, one } from "./client.ts";
import type { Run } from "./runs.ts";
import { run, watch } from "./schema/index.ts";

export type Watch = typeof watch.$inferSelect;
export type WatchRow = typeof watch.$inferInsert;
export type WatchWithLastFiring = Watch & { lastFiredAt: Date | null };

/** The runs one firing made. A firing's runs share one `queued_at`. */
export interface Firing {
  firedAt: Date;
  runs: Run[];
}

export const list = async (
  db: Database,
  filter: { projectId?: string } = {},
): Promise<WatchWithLastFiring[]> => {
  const last = db
    .select({ watchId: run.watchId, lastFiredAt: max(run.queuedAt).as("last_fired_at") })
    .from(run)
    .groupBy(run.watchId)
    .as("last");
  return db
    .select({ ...getTableColumns(watch), lastFiredAt: last.lastFiredAt })
    .from(watch)
    .leftJoin(last, eq(last.watchId, watch.id))
    .where(filter.projectId === undefined ? undefined : eq(watch.projectId, filter.projectId))
    .orderBy(asc(watch.name));
};

export const get = async (db: Database, id: string): Promise<Watch | undefined> =>
  (await db.select().from(watch).where(eq(watch.id, id)).limit(1))[0];

export const byName = async (db: Database, name: string): Promise<Watch | undefined> =>
  (await db.select().from(watch).where(eq(watch.name, name)).limit(1))[0];

export const create = async (db: Database, values: WatchRow): Promise<Watch> =>
  one(await db.insert(watch).values(values).returning());

export const update = async (
  db: Database,
  id: string,
  patch: WatchPatch,
): Promise<Watch | undefined> =>
  (await db.update(watch).set(patch).where(eq(watch.id, id)).returning())[0];

/** Removes the watch. Its runs stay, unlinked. */
export const remove = async (db: Database, id: string): Promise<Watch | undefined> =>
  (await db.delete(watch).where(eq(watch.id, id)).returning())[0];

/** The latest firings of a watch, newest first, each with its runs. */
export const firings = async (db: Database, watchId: string, limit = 20): Promise<Firing[]> => {
  const times = db
    .selectDistinct({ queuedAt: run.queuedAt })
    .from(run)
    .where(eq(run.watchId, watchId))
    .orderBy(desc(run.queuedAt))
    .limit(limit);
  const rows = await db
    .select()
    .from(run)
    .where(and(eq(run.watchId, watchId), inArray(run.queuedAt, times)))
    .orderBy(desc(run.queuedAt), asc(run.id));
  const byTime = Map.groupBy(rows, (r) => r.queuedAt.getTime());
  return [...byTime.values()].map((runs) => ({ firedAt: one(runs).queuedAt, runs }));
};
