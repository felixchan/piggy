import type { NewAgent } from "@piggy/door";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import { agent, project } from "./schema/index.ts";

export type Agent = typeof agent.$inferSelect;

/** What Piggy keeps of a key: its hash, and its first characters to tell it apart. */
export interface KeyRecord {
  keyHash: string;
  keyPrefix: string;
}

export const list = (db: Database): Promise<Agent[]> =>
  db.select().from(agent).orderBy(asc(agent.name));

export const byName = async (db: Database, name: string): Promise<Agent | undefined> =>
  (await db.select().from(agent).where(eq(agent.name, name)).limit(1))[0];

export const byIds = (db: Database | Transaction, ids: readonly string[]): Promise<Agent[]> =>
  ids.length === 0 ? Promise.resolve([]) : db.select().from(agent).where(inArray(agent.id, ids));

/** The live agent a key's hash belongs to; a revoked one, or a replaced key, finds none. */
export const byKeyHash = async (db: Database, keyHash: string): Promise<Agent | undefined> =>
  (
    await db
      .select()
      .from(agent)
      .where(and(eq(agent.keyHash, keyHash), isNull(agent.revokedAt)))
      .limit(1)
  )[0];

export const create = async (db: Database, values: NewAgent & KeyRecord): Promise<Agent> =>
  one(await db.insert(agent).values(values).returning());

/** What the owner may change of an agent once it is made. */
export type AgentChanges = Partial<Pick<NewAgent, "title" | "scopes" | "caps" | "projects">>;

/** Changes a live agent's title, scopes, caps or projects; read on its next call. */
export const update = async (
  db: Database,
  id: string,
  changes: AgentChanges,
): Promise<Agent | undefined> =>
  (
    await db
      .update(agent)
      .set(changes)
      .where(and(eq(agent.id, id), isNull(agent.revokedAt)))
      .returning()
  )[0];

/** A new key for a live agent; the old one stops working at once. */
export const replaceKey = async (
  db: Database,
  id: string,
  key: KeyRecord,
): Promise<Agent | undefined> =>
  (
    await db
      .update(agent)
      .set(key)
      .where(and(eq(agent.id, id), isNull(agent.revokedAt)))
      .returning()
  )[0];

/** Revokes an agent: its key stops working, and it stays in the log. */
export const revoke = async (db: Database, id: string): Promise<Agent | undefined> =>
  (
    await db
      .update(agent)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(agent.id, id), isNull(agent.revokedAt)))
      .returning()
  )[0];

/** Marks an agent seen now: every call through the door does. */
export const seen = async (db: Database, id: string): Promise<void> => {
  await db.update(agent).set({ lastSeenAt: sql`now()` }).where(eq(agent.id, id));
};

/**
 * The ids of the projects an agent may reach, or `undefined` for every
 * project (its list is empty). A slug that names no project reaches none.
 */
export const reach = async (
  db: Database,
  { projects }: Pick<Agent, "projects">,
): Promise<string[] | undefined> =>
  projects.length === 0
    ? undefined
    : (
        await db.select({ id: project.id }).from(project).where(inArray(project.slug, projects))
      ).map((row) => row.id);

/**
 * Holds the agent's write lock until the transaction ends: each of its
 * writes through the door checks its idempotency key and its caps, runs, and
 * is logged as one step, never beside another of its own.
 */
export const holdWriteLock = async (tx: Transaction, agentId: string): Promise<void> => {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`door:${agentId}`}, 0))`);
};
