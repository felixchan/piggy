import { TASK_CLAIM_HOURS, type TaskKind, type TaskStatus } from "@piggy/door";
import { and, asc, desc, eq, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import { task } from "./schema/index.ts";

export type Task = typeof task.$inferSelect;

export interface NewTaskRow {
  projectId: string | null;
  kind: TaskKind;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  assignee: string | null;
  dueAt: Date | null;
  createdBy: string;
}

/** A rule's task: what makes it once (`<rule>:<subject>:<due time>`). */
export interface RuleTaskRow extends NewTaskRow {
  ruleKey: string;
}

/** A claim not finished within `TASK_CLAIM_HOURS`: the task is open again. */
const lapsedClaim = (): SQL =>
  sql`${task.status} = 'claimed' and ${task.claimedAt} < now() - make_interval(hours => ${TASK_CLAIM_HOURS})`;

const reopened = { status: "open" as const, claimedBy: null, claimedAt: null };

export const create = async (db: Database, values: NewTaskRow): Promise<Task> =>
  one(await db.insert(task).values(values).returning());

/** A rule's task, made once by its key: undefined when it was made before. */
export const createOnce = async (
  db: Database | Transaction,
  values: RuleTaskRow,
): Promise<Task | undefined> =>
  (await db.insert(task).values(values).onConflictDoNothing().returning())[0];

/** Opens every task whose claim lapsed. Each list does, first. */
export const reopen = async (db: Database): Promise<void> => {
  await db.update(task).set(reopened).where(lapsedClaim());
};

/** Tasks newest first, or those of one status. */
export const list = async (
  db: Database,
  filter: { status?: TaskStatus; limit?: number } = {},
): Promise<Task[]> => {
  await reopen(db);
  return db
    .select()
    .from(task)
    .where(filter.status === undefined ? undefined : eq(task.status, filter.status))
    .orderBy(desc(task.createdAt), desc(task.id))
    .limit(filter.limit ?? 200);
};

export const get = async (db: Database, id: string): Promise<Task | undefined> =>
  (await db.select().from(task).where(eq(task.id, id)).limit(1))[0];

/**
 * Claims the oldest task an agent may take: open, or its claim lapsed;
 * assigned to it or to any agent; with no project, or one within its reach
 * (`undefined`: every project). One statement, its row locked and skipped by
 * any other claim at the same moment, so no task goes to two agents.
 */
export const next = async (
  db: Database,
  agentId: string,
  reach: readonly string[] | undefined,
): Promise<Task | undefined> => {
  const oldest = db
    .select({ id: task.id })
    .from(task)
    .where(
      and(
        or(eq(task.status, "open"), lapsedClaim()),
        or(isNull(task.assignee), eq(task.assignee, agentId)),
        reach === undefined
          ? undefined
          : or(isNull(task.projectId), inArray(task.projectId, reach)),
      ),
    )
    .orderBy(asc(task.createdAt), asc(task.id))
    .limit(1)
    .for("update", { skipLocked: true });
  return (
    await db
      .update(task)
      .set({ status: "claimed", claimedBy: agentId, claimedAt: sql`now()` })
      .where(inArray(task.id, oldest))
      .returning()
  )[0];
};

/** The agent's claimed task, done with its result; undefined if it holds no such task. */
export const done = async (
  db: Database,
  agentId: string,
  id: string,
  result: string,
): Promise<Task | undefined> =>
  (
    await db
      .update(task)
      .set({ status: "done", result, doneAt: sql`now()` })
      .where(and(eq(task.id, id), eq(task.claimedBy, agentId), eq(task.status, "claimed")))
      .returning()
  )[0];

/** The agent's claimed task, given back with why: open again for any agent it is meant for. */
export const release = async (
  db: Database,
  agentId: string,
  id: string,
  reason: string,
): Promise<Task | undefined> =>
  (
    await db
      .update(task)
      .set({ ...reopened, releasedReason: reason })
      .where(and(eq(task.id, id), eq(task.claimedBy, agentId), eq(task.status, "claimed")))
      .returning()
  )[0];

/** The owner drops a task that is open or claimed; a done one stays done. */
export const drop = async (db: Database, id: string): Promise<Task | undefined> =>
  (
    await db
      .update(task)
      .set({ status: "dropped" })
      .where(and(eq(task.id, id), inArray(task.status, ["open", "claimed"])))
      .returning()
  )[0];
