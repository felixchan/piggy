import type { InviteStatus, PaymentMethod, PayoutStatus } from "@piggy/creators";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import {
  attribution,
  creator,
  creatorProgram,
  earning,
  hold,
  payee,
  payout,
  statement,
} from "./schema/index.ts";

export type Payee = typeof payee.$inferSelect;
export type Payout = typeof payout.$inferSelect;
export type Statement = typeof statement.$inferSelect;

type Db = Database | Transaction;

// ── Payees ───────────────────────────────────────────────────────────────

/**
 * Asks for a creator's invite to the payout provider: the worker makes it, the provider
 * emailing it to them or not (`sendEmail`: the owner's own invite does; one
 * the portal shows doesn't). A fresh invite replaces the last; the tax
 * form on file and the recipient stay until the new one completes, so a
 * renewal holds no one.
 */
export const ask = async (
  db: Db,
  creatorId: string,
  paymentMethod: PaymentMethod,
  { sendEmail = true }: { sendEmail?: boolean } = {},
): Promise<Payee> =>
  one(
    await db
      .insert(payee)
      .values({ creatorId, paymentMethod, sendEmail })
      .onConflictDoUpdate({
        target: payee.creatorId,
        set: {
          inviteId: null,
          onboardingUrl: null,
          inviteStatus: "asked",
          paymentMethod,
          sendEmail,
          error: null,
        },
      })
      .returning(),
  );

/** Each creator's payee. */
export const payees = (db: Db, creatorIds: readonly string[]): Promise<Payee[]> =>
  creatorIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(payee)
        .where(inArray(payee.creatorId, [...creatorIds]));

/** The payees whose invite is still open (asked, or made and not yet answered), with their creator. */
export const openInvites = async (db: Database, projectId?: string) =>
  db
    .select({
      payee,
      creator: {
        id: creator.id,
        projectId: creator.projectId,
        name: creator.name,
        email: creator.email,
      },
    })
    .from(payee)
    .innerJoin(creator, eq(creator.id, payee.creatorId))
    .where(
      and(
        inArray(payee.inviteStatus, ["asked", "created"]),
        projectId === undefined ? undefined : eq(creator.projectId, projectId),
      ),
    )
    .orderBy(asc(payee.createdAt));

/** The projects with an open invite: what the hourly sync walks. */
export const projectsInviting = async (db: Database): Promise<string[]> =>
  (
    await db
      .selectDistinct({ projectId: creator.projectId })
      .from(payee)
      .innerJoin(creator, eq(creator.id, payee.creatorId))
      .where(inArray(payee.inviteStatus, ["asked", "created"]))
  ).map((row) => row.projectId);

/** What the provider made of an asked invite, kept as soon as it is known. */
export const invited = async (
  db: Db,
  id: string,
  made: { inviteId: string; onboardingUrl: string; status: InviteStatus },
): Promise<void> => {
  await db
    .update(payee)
    .set({ ...made, inviteStatus: made.status, error: null })
    .where(and(eq(payee.id, id), eq(payee.inviteStatus, "asked")));
};

/** Why the provider wouldn't make the invite: the payee stays asked, and the next sync tries again. */
export const inviteFailed = async (db: Db, id: string, error: string): Promise<void> => {
  await db.update(payee).set({ error }).where(eq(payee.id, id));
};

/** An invite that closed without completing: expired, or declined. */
export const inviteClosed = async (
  db: Db,
  id: string,
  status: Extract<InviteStatus, "expired" | "declined">,
): Promise<void> => {
  await db.update(payee).set({ inviteStatus: status }).where(eq(payee.id, id));
};

/**
 * A completed invite: the recipient and the tax form's time recorded, and
 * in the same transaction the creator's `no_tax_form` hold closed.
 */
export const completed = (
  db: Database,
  id: string,
  done: { recipientId: string; taxFormOnFileAt: Date; taxFormExpiresAt: Date | null },
): Promise<Payee | undefined> =>
  db.transaction(async (tx) => {
    const [row] = await tx
      .update(payee)
      .set({ ...done, inviteStatus: "completed", error: null })
      .where(eq(payee.id, id))
      .returning();
    if (!row) return undefined;
    await tx
      .update(hold)
      .set({ closedAt: sql`now()` })
      .where(
        and(
          eq(hold.creatorId, row.creatorId),
          eq(hold.reason, "no_tax_form"),
          isNull(hold.closedAt),
        ),
      );
    return row;
  });

/**
 * Of some creators, those the provider can't pay yet: no recipient, or no tax
 * form on file, or one that has run out by `at`.
 */
export const untaxed = async (
  db: Db,
  creatorIds: readonly string[],
  at: Date,
): Promise<string[]> => {
  if (creatorIds.length === 0) return [];
  const ready = await db
    .select({ creatorId: payee.creatorId })
    .from(payee)
    .where(
      and(
        inArray(payee.creatorId, [...creatorIds]),
        isNotNull(payee.recipientId),
        isNotNull(payee.taxFormOnFileAt),
        or(isNull(payee.taxFormExpiresAt), sql`${payee.taxFormExpiresAt} > ${at}`),
      ),
    );
  const paid = new Set(ready.map((row) => row.creatorId));
  return creatorIds.filter((id) => !paid.has(id));
};

/**
 * Opens a `no_tax_form` hold on each of these creators, once: a hold's
 * `ref` is the creator, so an open one isn't opened again.
 */
export const holdUntaxed = async (db: Db, creatorIds: readonly string[]): Promise<void> => {
  if (creatorIds.length === 0) return;
  await db
    .insert(hold)
    .values(
      creatorIds.map((creatorId) => ({
        creatorId,
        reason: "no_tax_form" as const,
        ref: creatorId,
      })),
    )
    .onConflictDoNothing();
};

/**
 * The payees whose tax form runs out by `before`, of the projects whose
 * program is on: what `renew_tax_form` walks.
 */
export const expiring = (db: Database, before: Date) =>
  db
    .select({
      payee,
      creator: { id: creator.id, projectId: creator.projectId, name: creator.name },
    })
    .from(payee)
    .innerJoin(creator, eq(creator.id, payee.creatorId))
    .innerJoin(creatorProgram, eq(creatorProgram.projectId, creator.projectId))
    .where(
      and(
        eq(creatorProgram.enabled, true),
        isNotNull(payee.taxFormExpiresAt),
        lte(payee.taxFormExpiresAt, before),
      ),
    );

// ── Payouts ──────────────────────────────────────────────────────────────

/** One creator's payout as a batch approves it: the lines it pays, and its statement's sums. */
export interface ApprovedPayout {
  creatorId: string;
  amountCents: number;
  paymentMethod: PaymentMethod;
  lineIds: readonly string[];
  paymentsCents: number;
  refundsCents: number;
}

/**
 * **A batch approved, inside the approval's transaction:** a payout per
 * creator (`approved`), each of its lines linked to it, and its statement.
 * A line already paid, or one the batch didn't name, is refused: the
 * transaction rolls back, and nothing is approved.
 */
export const approveBatch = async (
  tx: Transaction,
  batch: {
    projectId: string;
    proposalId: string;
    period: string;
    payouts: readonly ApprovedPayout[];
  },
): Promise<Payout[]> => {
  const made: Payout[] = [];
  for (const each of batch.payouts) {
    const [row] = await tx
      .insert(payout)
      .values({
        creatorId: each.creatorId,
        projectId: batch.projectId,
        period: batch.period,
        amountCents: each.amountCents,
        paymentMethod: each.paymentMethod,
        proposalId: batch.proposalId,
      })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new Error(`a creator already has a payout for ${batch.period}`);
    const linked = await tx
      .update(earning)
      .set({ payoutId: row.id })
      .where(
        and(
          inArray(earning.id, [...each.lineIds]),
          isNull(earning.payoutId),
          sql`${earning.attributionId} in (select ${attribution.id} from ${attribution} where ${attribution.creatorId} = ${each.creatorId})`,
        ),
      )
      .returning({ amountCents: earning.amountCents });
    const sum = linked.reduce((total, line) => total + line.amountCents, 0);
    if (linked.length !== each.lineIds.length || sum !== each.amountCents) {
      throw new Error("some of the batch's lines were paid, or changed, since it was proposed");
    }
    await tx.insert(statement).values({
      creatorId: each.creatorId,
      payoutId: row.id,
      period: batch.period,
      paymentsCents: each.paymentsCents,
      refundsCents: each.refundsCents,
      amountCents: each.amountCents,
      lines: each.lineIds.length,
    });
    made.push(row);
  }
  return made;
};

export const get = async (db: Db, id: string): Promise<Payout | undefined> =>
  (await db.select().from(payout).where(eq(payout.id, id)).limit(1))[0];

/** A project's payouts in some statuses, oldest first. */
export const inStatus = (
  db: Db,
  projectId: string,
  statuses: readonly PayoutStatus[],
): Promise<Payout[]> =>
  db
    .select()
    .from(payout)
    .where(and(eq(payout.projectId, projectId), inArray(payout.status, [...statuses])))
    .orderBy(asc(payout.createdAt), asc(payout.id));

/** Every project with a payout in one of these statuses. */
export const projectsWith = async (
  db: Database,
  statuses: readonly PayoutStatus[],
): Promise<string[]> =>
  (
    await db
      .selectDistinct({ projectId: payout.projectId })
      .from(payout)
      .where(inArray(payout.status, [...statuses]))
  ).map((row) => row.projectId);

/**
 * Moves a payout on, only from the statuses named: what the provider said, kept
 * as soon as it is known. Undefined if it had moved meanwhile.
 */
export const advance = async (
  db: Db,
  id: string,
  from: readonly PayoutStatus[],
  set: Partial<Pick<Payout, "status" | "requestId" | "transactionId" | "error" | "sentAt">>,
): Promise<Payout | undefined> =>
  (
    await db
      .update(payout)
      .set(set)
      .where(and(eq(payout.id, id), inArray(payout.status, [...from])))
      .returning()
  )[0];

/**
 * A payout that failed, with the provider's words: its lines let go in the same
 * transaction, so the next batch pays them. Only from a status not final.
 */
export const fail = (
  db: Database,
  id: string,
  from: readonly PayoutStatus[],
  error: string,
): Promise<Payout | undefined> =>
  db.transaction(async (tx) => {
    const failed = await advance(tx, id, from, { status: "failed", error });
    if (failed) await tx.update(earning).set({ payoutId: null }).where(eq(earning.payoutId, id));
    return failed;
  });

/** A project's payouts, newest first, each with its creator's name and country. */
export const ofProject = async (db: Database, projectId: string) =>
  (
    await db
      .select({ payout, creatorName: creator.name, country: creator.country })
      .from(payout)
      .innerJoin(creator, eq(creator.id, payout.creatorId))
      .where(eq(payout.projectId, projectId))
      .orderBy(desc(payout.period), asc(creator.name))
  ).map((row) => ({ ...row.payout, creatorName: row.creatorName, country: row.country }));

/** Each creator's payouts, newest first. */
export const ofCreators = (db: Database, creatorIds: readonly string[]): Promise<Payout[]> =>
  creatorIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(payout)
        .where(inArray(payout.creatorId, [...creatorIds]))
        .orderBy(desc(payout.period));

/** Some payouts' statements. */
export const statements = (db: Database, payoutIds: readonly string[]): Promise<Statement[]> =>
  payoutIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(statement)
        .where(inArray(statement.payoutId, [...payoutIds]))
        .orderBy(desc(statement.period));

/** A payout's statement, marked sent to its creator once: undefined when it was before. */
export const statementSent = async (
  db: Db,
  payoutId: string,
  at: Date,
): Promise<Statement | undefined> =>
  (
    await db
      .update(statement)
      .set({ sentAt: at })
      .where(and(eq(statement.payoutId, payoutId), isNull(statement.sentAt)))
      .returning()
  )[0];

/** Payouts sent since a moment, oldest first: what `payouts.track` keeps reading for a reversal. */
export const sentSince = (db: Db, projectId: string, since: Date): Promise<Payout[]> =>
  db
    .select()
    .from(payout)
    .where(
      and(
        eq(payout.projectId, projectId),
        eq(payout.status, "sent"),
        sql`${payout.sentAt} >= ${since}`,
      ),
    )
    .orderBy(asc(payout.sentAt));

/** Every project with a payout sent since a moment. */
export const projectsSentSince = async (db: Database, since: Date): Promise<string[]> =>
  (
    await db
      .selectDistinct({ projectId: payout.projectId })
      .from(payout)
      .where(and(eq(payout.status, "sent"), sql`${payout.sentAt} >= ${since}`))
  ).map((row) => row.projectId);
