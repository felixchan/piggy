import type { CodeStatus, ProgramOfferStatus } from "@piggy/creators";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import { creator, creatorCode, deal, programOffer } from "./schema/index.ts";

export type ProgramOffer = typeof programOffer.$inferSelect;
export type CreatorCode = typeof creatorCode.$inferSelect;

type Db = Database | Transaction;

// ── The program's offer ──────────────────────────────────────────────────

/** A project's offer, once Piggy has asked Apple for it. */
export const offerOf = async (db: Db, projectId: string): Promise<ProgramOffer | undefined> =>
  (await db.select().from(programOffer).where(eq(programOffer.projectId, projectId)).limit(1))[0];

/**
 * **The program's offer begun:** its row, `making`, with the terms it is
 * made with, begun now unless said. A project has one; one already begun
 * is returned as it is.
 */
export const beginOffer = async (
  db: Db,
  values: Pick<ProgramOffer, "projectId" | "product" | "freePeriod" | "referenceName"> & {
    createdAt?: Date;
  },
): Promise<ProgramOffer> => {
  await db.insert(programOffer).values(values).onConflictDoNothing();
  return one(
    await db.select().from(programOffer).where(eq(programOffer.projectId, values.projectId)),
  );
};

/**
 * Moves the program's offer on: some fields set, its status from one to
 * another. Undefined if it was no longer in `from`.
 */
export const advanceOffer = async (
  db: Db,
  projectId: string,
  from: readonly ProgramOfferStatus[],
  set: Partial<Pick<ProgramOffer, "status" | "appleOfferId" | "error">>,
): Promise<ProgramOffer | undefined> =>
  (
    await db
      .update(programOffer)
      .set(set)
      .where(and(eq(programOffer.projectId, projectId), inArray(programOffer.status, [...from])))
      .returning()
  )[0];

// ── The creators' codes ──────────────────────────────────────────────────

/** Queues a deal's code, inside the approval's transaction: the worker makes it. */
export const queue = async (
  tx: Transaction,
  values: { dealId: string; projectId: string },
): Promise<CreatorCode> => one(await tx.insert(creatorCode).values(values).returning());

/** A code of a project's. */
export const ofProject = async (
  db: Database,
  projectId: string,
  id: string,
): Promise<CreatorCode | undefined> =>
  (
    await db
      .select()
      .from(creatorCode)
      .where(and(eq(creatorCode.projectId, projectId), eq(creatorCode.id, id)))
      .limit(1)
  )[0];

/** A project's codes in some statuses, oldest first: the order they are made in. */
export const inStatus = (
  db: Db,
  projectId: string,
  statuses: readonly CodeStatus[],
): Promise<CreatorCode[]> =>
  db
    .select()
    .from(creatorCode)
    .where(and(eq(creatorCode.projectId, projectId), inArray(creatorCode.status, [...statuses])))
    .orderBy(asc(creatorCode.createdAt), asc(creatorCode.id));

/** Every project with a code in one of these statuses. */
export const projectsWith = async (
  db: Database,
  statuses: readonly CodeStatus[],
): Promise<string[]> =>
  (
    await db
      .selectDistinct({ projectId: creatorCode.projectId })
      .from(creatorCode)
      .where(inArray(creatorCode.status, [...statuses]))
  ).map((row) => row.projectId);

/** Each deal's code. */
export const ofDeals = (db: Db, dealIds: readonly string[]): Promise<CreatorCode[]> =>
  dealIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(creatorCode)
        .where(inArray(creatorCode.dealId, [...dealIds]));

/**
 * Moves a code on: some fields set, its status from one to another.
 * Undefined if it was no longer in `from`, so two hands can't both move it.
 */
export const advance = async (
  db: Db,
  id: string,
  from: readonly CodeStatus[],
  set: Partial<Pick<CreatorCode, "status" | "appleCodeId" | "error">>,
): Promise<CreatorCode | undefined> =>
  (
    await db
      .update(creatorCode)
      .set(set)
      .where(and(eq(creatorCode.id, id), inArray(creatorCode.status, [...from])))
      .returning()
  )[0];

/** A code's deal and its creator. */
export const dealAndCreatorOf = async (db: Db, codeId: string) =>
  (
    await db
      .select({ deal, creator })
      .from(creatorCode)
      .innerJoin(deal, eq(deal.id, creatorCode.dealId))
      .innerJoin(creator, eq(creator.id, deal.creatorId))
      .where(eq(creatorCode.id, codeId))
      .limit(1)
  )[0];

/**
 * A project's codes whose deal has ended while they haven't: whatever
 * their status, the sweep ends each.
 */
export const ofEndedDeals = (db: Database, projectId: string): Promise<CreatorCode[]> =>
  db
    .select({ code: creatorCode })
    .from(creatorCode)
    .innerJoin(deal, eq(deal.id, creatorCode.dealId))
    .where(
      and(
        eq(creatorCode.projectId, projectId),
        eq(deal.status, "ended"),
        ne(creatorCode.status, "ended"),
      ),
    )
    .orderBy(asc(creatorCode.createdAt))
    .then((rows) => rows.map((row) => row.code));

/** Every project with a code whose deal has ended and it hasn't. */
export const projectsWithEndedDeals = async (db: Database): Promise<string[]> =>
  (
    await db
      .selectDistinct({ projectId: creatorCode.projectId })
      .from(creatorCode)
      .innerJoin(deal, eq(deal.id, creatorCode.dealId))
      .where(and(eq(deal.status, "ended"), ne(creatorCode.status, "ended")))
  ).map((row) => row.projectId);
