import type { NewMoment } from "@piggy/tool-moments";
import { and, asc, eq } from "drizzle-orm";
import { type Database, one } from "./client.ts";
import { moment } from "./schema/index.ts";

export type Moment = typeof moment.$inferSelect;

/** A project's own dates, in order of date. */
export const list = (db: Database, projectId: string): Promise<Moment[]> =>
  db
    .select()
    .from(moment)
    .where(eq(moment.projectId, projectId))
    .orderBy(asc(moment.date), asc(moment.name), asc(moment.id));

export const create = async (
  db: Database,
  projectId: string,
  { until, ...values }: NewMoment,
): Promise<Moment> =>
  one(
    await db
      .insert(moment)
      .values({ projectId, ...values, until: until ?? null })
      .returning(),
  );

/** Removes one of a project's dates; another project's is out of reach. */
export const remove = async (
  db: Database,
  projectId: string,
  id: string,
): Promise<Moment | undefined> =>
  (
    await db
      .delete(moment)
      .where(and(eq(moment.projectId, projectId), eq(moment.id, id)))
      .returning()
  )[0];
