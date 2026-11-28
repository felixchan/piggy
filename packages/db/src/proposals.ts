import type { ProposalStatus } from "@piggy/door";
import { and, count, desc, eq, lte, sql } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import { proposal } from "./schema/index.ts";

export type Proposal = typeof proposal.$inferSelect;

export interface NewProposal {
  projectId: string | null;
  kind: string;
  payload: unknown;
  summary: string;
  /** The agent; null for Piggy itself. */
  proposedBy: string | null;
  expiresAt: Date;
}

/** What deciding came to: decided, refused (it was no longer waiting), or not found. */
export type Decided =
  | { decided: Proposal }
  | { refused: Exclude<ProposalStatus, "waiting"> }
  | { missing: true };

export const create = async (db: Database, values: NewProposal): Promise<Proposal> =>
  one(await db.insert(proposal).values(values).returning());

/**
 * Marks every waiting proposal past its `expires_at` expired. No job runs
 * it: each list and each decision does, first, so a lapsed proposal is never
 * seen waiting nor approved.
 */
export const expire = async (db: Database | Transaction): Promise<void> => {
  await db
    .update(proposal)
    .set({ status: "expired" })
    .where(and(eq(proposal.status, "waiting"), lte(proposal.expiresAt, sql`now()`)));
};

/** Proposals newest first: every one, or one agent's, or those of one status. */
export const list = async (
  db: Database,
  filter: { proposedBy?: string; status?: ProposalStatus; limit?: number } = {},
): Promise<Proposal[]> => {
  await expire(db);
  return db
    .select()
    .from(proposal)
    .where(
      and(
        filter.proposedBy === undefined ? undefined : eq(proposal.proposedBy, filter.proposedBy),
        filter.status === undefined ? undefined : eq(proposal.status, filter.status),
      ),
    )
    .orderBy(desc(proposal.createdAt), desc(proposal.id))
    .limit(filter.limit ?? 200);
};

export const get = async (db: Database, id: string): Promise<Proposal | undefined> => {
  await expire(db);
  return (await db.select().from(proposal).where(eq(proposal.id, id)).limit(1))[0];
};

/** A project's waiting proposal of one kind, if one waits. */
export const waitingOf = async (
  db: Database | Transaction,
  projectId: string,
  kind: string,
): Promise<Proposal | undefined> => {
  await expire(db);
  return (
    await db
      .select()
      .from(proposal)
      .where(
        and(
          eq(proposal.projectId, projectId),
          eq(proposal.kind, kind),
          eq(proposal.status, "waiting"),
        ),
      )
      .limit(1)
  )[0];
};

/** A project's waiting proposals of one kind whose payload holds a field's value. */
export const waitingWith = async (
  db: Database | Transaction,
  projectId: string,
  kind: string,
  field: string,
  value: string,
): Promise<Proposal[]> => {
  await expire(db);
  return db
    .select()
    .from(proposal)
    .where(
      and(
        eq(proposal.projectId, projectId),
        eq(proposal.kind, kind),
        eq(proposal.status, "waiting"),
        sql`${proposal.payload} ->> ${field} = ${value}`,
      ),
    );
};

/** A project's proposals of one kind, newest first: every status. */
export const ofKind = async (
  db: Database,
  projectId: string,
  kind: string,
  limit = 24,
): Promise<Proposal[]> => {
  await expire(db);
  return db
    .select()
    .from(proposal)
    .where(and(eq(proposal.projectId, projectId), eq(proposal.kind, kind)))
    .orderBy(desc(proposal.createdAt), desc(proposal.id))
    .limit(limit);
};

/** How many wait on the owner. */
export const waiting = async (db: Database): Promise<number> => {
  await expire(db);
  const [row] = await db
    .select({ waiting: count() })
    .from(proposal)
    .where(eq(proposal.status, "waiting"));
  return row?.waiting ?? 0;
};

/** The waiting proposal, locked for the decision; or why there is none to decide. */
const lockWaiting = async (
  tx: Transaction,
  id: string,
): Promise<{ waiting: Proposal } | Exclude<Decided, { decided: Proposal }>> => {
  await expire(tx);
  const [row] = await tx.select().from(proposal).where(eq(proposal.id, id)).for("update");
  if (!row) return { missing: true };
  if (row.status !== "waiting") return { refused: row.status };
  return { waiting: row };
};

/**
 * Approves a waiting proposal: `apply` runs once, in the transaction that
 * marks it approved, and what it made is the proposal's `ref`; what the owner
 * changed on approval is kept as `changes`. If `apply`
 * throws, the transaction rolls back and the error is thrown on: the caller
 * marks it failed (`fail`).
 */
export const approve = (
  db: Database,
  id: string,
  note: string,
  apply: (tx: Transaction, waiting: Proposal) => Promise<{ ref: string }>,
  changes: Record<string, unknown> | null = null,
): Promise<Decided> =>
  db.transaction(async (tx) => {
    const locked = await lockWaiting(tx, id);
    if (!("waiting" in locked)) return locked;
    const { ref } = await apply(tx, locked.waiting);
    const decided = one(
      await tx
        .update(proposal)
        .set({
          status: "approved",
          note,
          ref,
          changes,
          decidedAt: sql`now()`,
          appliedAt: sql`now()`,
        })
        .where(eq(proposal.id, id))
        .returning(),
    );
    return { decided };
  });

/** A proposal whose `apply` threw: failed, with why, and nothing else written. */
export const fail = async (
  db: Database,
  id: string,
  note: string,
  error: string,
): Promise<Proposal | undefined> =>
  (
    await db
      .update(proposal)
      .set({ status: "failed", note, error, decidedAt: sql`now()` })
      .where(and(eq(proposal.id, id), eq(proposal.status, "waiting")))
      .returning()
  )[0];

export const decline = (db: Database, id: string, note: string): Promise<Decided> =>
  db.transaction(async (tx) => {
    const locked = await lockWaiting(tx, id);
    if (!("waiting" in locked)) return locked;
    const decided = one(
      await tx
        .update(proposal)
        .set({ status: "declined", note, decidedAt: sql`now()` })
        .where(eq(proposal.id, id))
        .returning(),
    );
    return { decided };
  });
