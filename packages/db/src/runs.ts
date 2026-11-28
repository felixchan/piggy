import type { RunStatus } from "@piggy/core";
import { and, asc, desc, eq, ilike, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { type Database, one } from "./client.ts";
import { run } from "./schema/index.ts";

export type Run = typeof run.$inferSelect;
export type RunRow = typeof run.$inferInsert;

export interface RunFilter {
  toolId?: string;
  /** A project's id; `null` for runs filed into none; absent for every run. */
  projectId?: string | null;
  status?: RunStatus;
  /**
   * The projects a reader may see, by id: runs filed in one of them or in
   * none. Absent, every run.
   */
  reach?: readonly string[];
  /** Text searched in the input. */
  q?: string;
  cursor?: string;
  limit: number;
}

/** A page boundary: the last run's `queued_at` and id, in the order runs are listed. */
const cursorOf = (row: Pick<Run, "queuedAt" | "id">) => `${row.queuedAt.toISOString()}~${row.id}`;

const afterCursor = (cursor: string) => {
  const [at, id] = cursor.split("~");
  return sql`(${run.queuedAt}, ${run.id}) < (${at}::timestamptz, ${id}::uuid)`;
};

const likeText = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const byProject = (projectId: string | null | undefined) =>
  projectId === undefined
    ? undefined
    : projectId === null
      ? isNull(run.projectId)
      : eq(run.projectId, projectId);

export const list = async (
  db: Database,
  filter: RunFilter,
): Promise<{ runs: Run[]; nextCursor: string | null }> => {
  const rows = await db
    .select()
    .from(run)
    .where(
      and(
        filter.toolId === undefined ? undefined : eq(run.toolId, filter.toolId),
        byProject(filter.projectId),
        filter.reach === undefined
          ? undefined
          : or(isNull(run.projectId), inArray(run.projectId, filter.reach)),
        filter.status === undefined ? undefined : eq(run.status, filter.status),
        filter.q === undefined ? undefined : ilike(sql`${run.input}::text`, likeText(filter.q)),
        filter.cursor === undefined ? undefined : afterCursor(filter.cursor),
      ),
    )
    .orderBy(desc(run.queuedAt), desc(run.id))
    .limit(filter.limit + 1);
  const page = rows.slice(0, filter.limit);
  const last = page.at(-1);
  return { runs: page, nextCursor: rows.length > filter.limit && last ? cursorOf(last) : null };
};

export const get = async (db: Database, id: string): Promise<Run | undefined> =>
  (await db.select().from(run).where(eq(run.id, id)).limit(1))[0];

export const insert = (db: Database, rows: RunRow[]): Promise<Run[]> =>
  db.insert(run).values(rows).returning();

/** Files a run into a project, whenever it was made. */
export const file = async (db: Database, id: string, projectId: string): Promise<Run | undefined> =>
  (await db.update(run).set({ projectId }).where(eq(run.id, id)).returning())[0];

/** The latest earlier run that asked the same thing and succeeded. */
export const previous = async (
  db: Database,
  of: Pick<Run, "id" | "inputKey" | "queuedAt">,
): Promise<Run | undefined> =>
  (
    await db
      .select()
      .from(run)
      .where(
        and(
          eq(run.inputKey, of.inputKey),
          eq(run.status, "succeeded"),
          lt(run.queuedAt, of.queuedAt),
          ne(run.id, of.id),
        ),
      )
      .orderBy(desc(run.queuedAt))
      .limit(1)
  )[0];

/** How many runs `history` gives at most: about three months of a daily watch. */
export const HISTORY_LIMIT = 90;

/** Every run that asked the same thing and succeeded, newest first, at most `limit`. */
export const history = (
  db: Database,
  of: Pick<Run, "inputKey">,
  limit = HISTORY_LIMIT,
): Promise<Run[]> =>
  db
    .select()
    .from(run)
    .where(and(eq(run.inputKey, of.inputKey), eq(run.status, "succeeded")))
    .orderBy(desc(run.queuedAt), desc(run.id))
    .limit(limit);

/**
 * A run's cell: the term and country its input asked, the term lower-cased.
 * A tool's other inputs (a search's `limit`, a suggestion's `expand`) are
 * not part of it, so runs that differ only in those share a cell.
 */
const termOf = sql<string>`lower(${run.input}->>'term')`;
const countryOf = sql<string>`(${run.input}->>'country')`;

export interface CellQuery {
  toolIds: readonly string[];
  terms: readonly string[];
  countries: readonly string[];
  statuses: readonly RunStatus[];
}

/** The newest run in one cell: its tool, the cell's term and country, and the run. */
export interface InCell {
  term: string;
  country: string;
  run: Run;
}

/**
 * The newest run of each tool in each cell, among runs in `statuses`: one
 * row per tool, term and country that has one. Terms match whatever their
 * case. With `succeeded`, it is each cell's latest answer; with `queued`
 * and `running`, the cells already being asked.
 */
export const latestPerCell = (db: Database, query: CellQuery): Promise<InCell[]> =>
  db
    .selectDistinctOn([run.toolId, termOf, countryOf], { term: termOf, country: countryOf, run })
    .from(run)
    .where(
      and(
        inArray(run.toolId, [...query.toolIds]),
        inArray(
          termOf,
          query.terms.map((term) => term.trim().toLowerCase()),
        ),
        inArray(countryOf, [...query.countries]),
        inArray(run.status, [...query.statuses]),
      ),
    )
    .orderBy(asc(run.toolId), asc(termOf), asc(countryOf), desc(run.queuedAt), desc(run.id));

// The life of a run, as the worker moves it.

export const start = async (db: Database, id: string): Promise<Run | undefined> =>
  (
    await db
      .update(run)
      .set({ status: "running", startedAt: new Date(), attempts: sql`${run.attempts} + 1` })
      .where(eq(run.id, id))
      .returning()
  )[0];

export const succeed = async (db: Database, id: string, output: unknown): Promise<Run> =>
  one(
    await db
      .update(run)
      .set({ status: "succeeded", output, error: null, finishedAt: new Date() })
      .where(eq(run.id, id))
      .returning(),
  );

/** An attempt failed and another will follow: the run waits in the queue again. */
export const retrying = async (db: Database, id: string, error: string): Promise<Run> =>
  one(await db.update(run).set({ status: "queued", error }).where(eq(run.id, id)).returning());

/** The last attempt failed. */
export const fail = async (db: Database, id: string, error: string): Promise<Run> =>
  one(
    await db
      .update(run)
      .set({ status: "failed", error, finishedAt: new Date() })
      .where(eq(run.id, id))
      .returning(),
  );
