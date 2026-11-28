import { and, desc, eq, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import {
  agreementAcceptance,
  creator,
  creatorCode,
  creatorProgram,
  deal,
  portalLimit,
  programOffer,
  project,
} from "./schema/index.ts";

export type AgreementAcceptance = typeof agreementAcceptance.$inferSelect;

type Db = Database | Transaction;

/** Which of its two hosts the portal was asked on. */
export type PortalSide = "go" | "creators";

/**
 * The project a host belongs to, and which of its program's two hosts it
 * is: undefined for a host no program names.
 */
export const projectAt = async (db: Database, host: string) => {
  const [row] = await db
    .select({ project, goHost: creatorProgram.goHost, creatorsHost: creatorProgram.creatorsHost })
    .from(creatorProgram)
    .innerJoin(project, eq(project.id, creatorProgram.projectId))
    .where(sql`${creatorProgram.goHost} = ${host} or ${creatorProgram.creatorsHost} = ${host}`)
    .limit(1);
  if (!row) return undefined;
  const side: PortalSide = row.goHost === host ? "go" : "creators";
  return { project: row.project, side };
};

/** A project's creator by their word, any case; the archived among them. */
export const creatorByWord = async (db: Db, projectId: string, word: string) =>
  (
    await db
      .select()
      .from(creator)
      .where(and(eq(creator.projectId, projectId), eq(creator.word, word.toUpperCase())))
      .limit(1)
  )[0];

/**
 * The creators of a project at an email, any case, each with their running
 * deal: whom a signed-in person is. The newest deal first.
 */
export const creatorsAt = async (db: Db, projectId: string, email: string) =>
  db
    .select({ creator, deal })
    .from(creator)
    .innerJoin(deal, and(eq(deal.creatorId, creator.id), ne(deal.status, "ended")))
    .where(
      and(
        eq(creator.projectId, projectId),
        sql`lower(${creator.email}) = lower(${email})`,
        isNull(creator.archivedAt),
      ),
    )
    .orderBy(desc(deal.approvedAt));

/**
 * **A creator's code as the code page reads it:** their running deal and
 * its code, with whether it is live: the code `active` at Apple inside the
 * program's offer, itself `active`. Undefined with no deal running.
 */
export const codeOf = async (db: Db, creatorId: string) => {
  const [row] = await db
    .select({ deal, code: creatorCode, offerStatus: programOffer.status })
    .from(deal)
    .innerJoin(creator, eq(creator.id, deal.creatorId))
    .leftJoin(creatorCode, eq(creatorCode.dealId, deal.id))
    .leftJoin(programOffer, eq(programOffer.projectId, creator.projectId))
    .where(and(eq(deal.creatorId, creatorId), ne(deal.status, "ended")))
    .limit(1);
  if (!row) return undefined;
  return {
    deal: row.deal,
    code: row.code,
    live: row.code?.status === "active" && row.offerStatus === "active",
  };
};

/**
 * **One more against a limit's window:** counts it, and answers how many
 * the window now holds. Every count first deletes the rows whose time has
 * gone, so no key (an address's hash) is kept past its day.
 */
export const count = async (
  db: Db,
  key: string,
  window: { start: Date; expiresAt: Date },
  now: Date,
): Promise<number> => {
  await db.delete(portalLimit).where(lt(portalLimit.expiresAt, now));
  const row = one(
    await db
      .insert(portalLimit)
      .values({ key, windowStart: window.start, count: 1, expiresAt: window.expiresAt })
      .onConflictDoUpdate({
        target: [portalLimit.key, portalLimit.windowStart],
        set: { count: sql`${portalLimit.count} + 1` },
      })
      .returning({ count: portalLimit.count }),
  );
  return row.count;
};

/** Every limit's row: what a test reads to see nothing is kept past its day. */
export const limitRows = (db: Database) => db.select().from(portalLimit);

/** A deal's signature, if it is signed. */
export const acceptance = async (
  db: Db,
  dealId: string,
): Promise<AgreementAcceptance | undefined> =>
  (await db.select().from(agreementAcceptance).where(eq(agreementAcceptance.dealId, dealId)))[0];

/**
 * **A deal signed:** its acceptance row and the deal's `accepted_at`, in
 * the caller's transaction. Undefined when it was signed already, so a
 * second submit signs nothing twice.
 */
export const accept = async (
  tx: Transaction,
  values: {
    dealId: string;
    creatorId: string;
    version: string;
    textHash: string;
    typedName: string;
    at: Date;
  },
): Promise<AgreementAcceptance | undefined> => {
  const { at, ...row } = values;
  const [made] = await tx
    .insert(agreementAcceptance)
    .values({ ...row, acceptedAt: at })
    .onConflictDoNothing()
    .returning();
  if (!made) return undefined;
  await tx
    .update(deal)
    .set({ acceptedAt: at })
    .where(and(eq(deal.id, values.dealId), isNull(deal.acceptedAt)));
  return made;
};

/** Each deal's signature. */
export const acceptances = (db: Db, dealIds: readonly string[]): Promise<AgreementAcceptance[]> =>
  dealIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(agreementAcceptance)
        .where(inArray(agreementAcceptance.dealId, [...dealIds]));

/** A deal and its creator: whom an invitation names. */
export const dealWithCreator = (db: Db, dealId: string) =>
  db
    .select({ deal, creator })
    .from(deal)
    .innerJoin(creator, eq(creator.id, deal.creatorId))
    .where(eq(deal.id, dealId))
    .limit(1);
