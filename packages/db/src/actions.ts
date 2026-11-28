import type { ActionActor, ActionOutcome } from "@piggy/door";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import { action } from "./schema/index.ts";

export type Action = typeof action.$inferSelect;

/** One row of the log: who, through which door tool or route, on what, and what it came to. */
export interface NewAction {
  actor: ActionActor;
  agentId: string | null;
  tool: string;
  projectId: string | null;
  /** Already redacted by the caller (`@piggy/secrets`). */
  input: unknown;
  outcome: ActionOutcome;
  reason?: string | null;
  ref?: string | null;
  idempotencyKey?: string | null;
  result?: unknown;
}

export const record = async (db: Database | Transaction, row: NewAction): Promise<Action> =>
  one(
    await db
      .insert(action)
      .values({ ...row, input: row.input ?? null, result: row.result ?? null })
      .returning(),
  );

/** Counts one read: one row per agent, door tool and day (UTC), incremented. */
export const countRead = async (
  db: Database,
  read: { agentId: string; tool: string; day: string },
): Promise<void> => {
  await db
    .insert(action)
    .values({ actor: "agent", ...read, outcome: "ok", input: null })
    .onConflictDoUpdate({
      target: [action.agentId, action.tool, action.day],
      targetWhere: sql`${action.day} is not null`,
      set: { count: sql`${action.count} + 1`, at: sql`now()` },
    });
};

/** The write an agent made under an idempotency key, if it made one. */
export const byIdempotencyKey = async (
  db: Database | Transaction,
  agentId: string,
  key: string,
): Promise<Action | undefined> =>
  (
    await db
      .select()
      .from(action)
      .where(and(eq(action.agentId, agentId), eq(action.idempotencyKey, key)))
      .limit(1)
  )[0];

/** An agent's successful calls of these door tools since a moment: what a cap counts. */
export const countSince = async (
  db: Database | Transaction,
  agentId: string,
  tools: readonly string[],
  since: Date,
): Promise<number> => {
  if (tools.length === 0) return 0;
  const [row] = await db
    .select({ calls: sql<number>`coalesce(sum(${action.count}), 0)::int` })
    .from(action)
    .where(
      and(
        eq(action.agentId, agentId),
        inArray(action.tool, tools),
        eq(action.outcome, "ok"),
        gte(action.at, since),
      ),
    );
  return row?.calls ?? 0;
};

/** An agent's log, newest first. */
export const ofAgent = (db: Database, agentId: string, limit = 200): Promise<Action[]> =>
  db
    .select()
    .from(action)
    .where(eq(action.agentId, agentId))
    .orderBy(desc(action.at), desc(action.id))
    .limit(limit);
