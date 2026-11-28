import type { StorefrontCode } from "@piggy/core";
import {
  type ChannelMeasurement,
  type CreatorFields,
  type CreatorStage,
  type CreatorUpdate,
  creatorStages,
  type DealTerms,
  defaultProgram,
  type NewChannel,
  type ProgramSettings,
  type ProgramUpdate,
} from "@piggy/creators";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import {
  channelMeasurement,
  creator,
  creatorChannel,
  creatorCode,
  creatorNote,
  creatorProgram,
  deal,
  proposal,
} from "./schema/index.ts";

export type Creator = typeof creator.$inferSelect;
export type Channel = typeof creatorChannel.$inferSelect;
export type Measurement = typeof channelMeasurement.$inferSelect;
export type Note = typeof creatorNote.$inferSelect;
export type Deal = typeof deal.$inferSelect;
export type Program = typeof creatorProgram.$inferSelect;

type Db = Database | Transaction;

const settingsOf = ({ projectId: _, createdAt: __, updatedAt: ___, ...settings }: Program) =>
  settings as ProgramSettings;

// ── The program ──────────────────────────────────────────────────────────

/** The project's program: its row, made with core's defaults the first time it is read. */
export const program = async (
  db: Db,
  projectId: string,
  countries: readonly StorefrontCode[],
): Promise<ProgramSettings> => {
  await db
    .insert(creatorProgram)
    .values({ projectId, ...defaultProgram(countries) })
    .onConflictDoNothing();
  return settingsOf(
    one(await db.select().from(creatorProgram).where(eq(creatorProgram.projectId, projectId))),
  );
};

/** Saves some of the program's settings; the program is made first if it isn't there. */
export const updateProgram = async (
  db: Database,
  projectId: string,
  countries: readonly StorefrontCode[],
  changes: ProgramUpdate,
): Promise<ProgramSettings> => {
  await program(db, projectId, countries);
  return settingsOf(
    one(
      await db
        .update(creatorProgram)
        .set(changes)
        .where(eq(creatorProgram.projectId, projectId))
        .returning(),
    ),
  );
};

/** One pitch reviewed: the program's `pitchReviews` counted down by one, never below zero. */
export const countDownPitchReviews = async (db: Db, projectId: string): Promise<void> => {
  await db
    .update(creatorProgram)
    .set({ pitchReviews: sql`${creatorProgram.pitchReviews} - 1` })
    .where(and(eq(creatorProgram.projectId, projectId), sql`${creatorProgram.pitchReviews} > 0`));
};

/** The projects whose program is on. */
export const enabledProjects = async (db: Database): Promise<string[]> =>
  (
    await db
      .select({ projectId: creatorProgram.projectId })
      .from(creatorProgram)
      .where(eq(creatorProgram.enabled, true))
  ).map((row) => row.projectId);

// ── Creators ─────────────────────────────────────────────────────────────

/** The creator who already has one of these handles in the project, if any. */
export const byHandle = async (
  db: Db,
  projectId: string,
  handles: readonly Pick<NewChannel, "platform" | "handle">[],
): Promise<Creator | undefined> => {
  if (handles.length === 0) return undefined;
  const matches = handles.map(
    ({ platform, handle }) =>
      sql`(${creatorChannel.platform} = ${platform} and lower(${creatorChannel.handle}) = lower(${handle}))`,
  );
  const [row] = await db
    .select({ creator })
    .from(creatorChannel)
    .innerJoin(creator, eq(creator.id, creatorChannel.creatorId))
    .where(and(eq(creatorChannel.projectId, projectId), sql`(${sql.join(matches, sql` or `)})`))
    .limit(1);
  return row?.creator;
};

export interface NewCreatorRow extends CreatorFields {
  projectId: string;
  foundBy: string | null;
  channels: readonly NewChannel[];
}

/** A candidate and their channels, each first measurement kept too, in one transaction. */
export const create = (db: Database, values: NewCreatorRow): Promise<Creator> =>
  db.transaction(async (tx) => {
    const { channels, ...fields } = values;
    const made = one(
      await tx
        .insert(creator)
        .values({
          ...fields,
          stage: "candidate",
          emailFoundAt: fields.email === null ? null : sql`now()`,
        })
        .returning(),
    );
    for (const channel of channels) {
      const added = one(
        await tx
          .insert(creatorChannel)
          .values({
            creatorId: made.id,
            projectId: made.projectId,
            platform: channel.platform,
            handle: channel.handle,
            url: channel.url,
          })
          .returning(),
      );
      if (channel.measured) await measureIn(tx, added.id, channel.measured, values.foundBy);
    }
    return made;
  });

export const get = async (db: Db, projectId: string, id: string): Promise<Creator | undefined> =>
  (
    await db
      .select()
      .from(creator)
      .where(and(eq(creator.projectId, projectId), eq(creator.id, id)))
      .limit(1)
  )[0];

/** Some creators of a project, by id, the archived among them. */
export const byIds = (db: Db, projectId: string, ids: readonly string[]): Promise<Creator[]> =>
  ids.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(creator)
        .where(and(eq(creator.projectId, projectId), inArray(creator.id, [...ids])));

/** A project's creators, oldest first: every one, or those of some stages; the archived left out. */
export const list = (
  db: Database,
  projectId: string,
  filter: { stages?: readonly CreatorStage[] } = {},
): Promise<Creator[]> =>
  db
    .select()
    .from(creator)
    .where(
      and(
        eq(creator.projectId, projectId),
        isNull(creator.archivedAt),
        filter.stages === undefined ? undefined : inArray(creator.stage, [...filter.stages]),
      ),
    )
    .orderBy(asc(creator.createdAt), asc(creator.id));

/** Changes a creator's own fields, never their stage, word or money. */
export const update = async (
  db: Database,
  projectId: string,
  id: string,
  changes: CreatorUpdate,
): Promise<Creator | undefined> =>
  (
    await db
      .update(creator)
      .set({
        ...changes,
        ...(changes.email === undefined
          ? {}
          : { emailFoundAt: changes.email === null ? null : sql`now()` }),
      })
      .where(and(eq(creator.projectId, projectId), eq(creator.id, id)))
      .returning()
  )[0];

/**
 * Moves a creator from the stage they are in now to `to`: the caller has
 * checked the move against core's table. A move into a closed stage ends
 * their running deal, in the same statement's transaction. Undefined if
 * they were no longer in `from`.
 */
export const move = async (
  db: Db,
  id: string,
  from: CreatorStage,
  to: CreatorStage,
): Promise<Creator | undefined> => {
  const moved = (
    await db
      .update(creator)
      .set({ stage: to })
      .where(and(eq(creator.id, id), eq(creator.stage, from)))
      .returning()
  )[0];
  if (moved && !creatorStages[to].open) {
    await db
      .update(deal)
      .set({ status: "ended", endedAt: sql`now()` })
      .where(and(eq(deal.creatorId, id), ne(deal.status, "ended")));
  }
  return moved;
};

/** Whether a statement failed on a unique index (Postgres's 23505), as drizzle wraps it. */
const uniqueViolated = (error: unknown): boolean =>
  [error, (error as { cause?: unknown } | null)?.cause].some(
    (e) => typeof e === "object" && e !== null && "code" in e && e.code === "23505",
  );

/**
 * **A creator's word, chosen by them**: kept once, like a
 * username. `taken` when another creator in the project has ever had it,
 * the unique index deciding between two who save it at once; undefined
 * when this creator has chosen theirs already, which is never changed.
 */
export const chooseWord = async (
  db: Db,
  id: string,
  word: string,
): Promise<Creator | "taken" | undefined> => {
  try {
    return (
      await db
        .update(creator)
        .set({ word })
        .where(and(eq(creator.id, id), isNull(creator.word)))
        .returning()
    )[0];
  } catch (error) {
    if (uniqueViolated(error)) return "taken";
    throw error;
  }
};

/** Whether a word is anyone's in the project, ever: archived and ended creators' included, since a word is never cleared. */
export const wordTaken = async (db: Db, projectId: string, word: string): Promise<boolean> =>
  (
    await db
      .select({ id: creator.id })
      .from(creator)
      .where(and(eq(creator.projectId, projectId), eq(creator.word, word)))
      .limit(1)
  ).length > 0;

export const archive = async (
  db: Database,
  projectId: string,
  id: string,
): Promise<Creator | undefined> =>
  (
    await db
      .update(creator)
      .set({ archivedAt: sql`now()` })
      .where(and(eq(creator.projectId, projectId), eq(creator.id, id), isNull(creator.archivedAt)))
      .returning()
  )[0];

// ── Channels and notes ───────────────────────────────────────────────────

export const channels = (db: Db, creatorIds: readonly string[]): Promise<Channel[]> =>
  creatorIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(creatorChannel)
        .where(inArray(creatorChannel.creatorId, [...creatorIds]))
        .orderBy(asc(creatorChannel.createdAt));

const measureIn = async (
  tx: Db,
  channelId: string,
  measured: ChannelMeasurement,
  by: string | null,
): Promise<Measurement> => {
  const kept = one(
    await tx
      .insert(channelMeasurement)
      .values({ channelId, ...measured, measuredBy: by })
      .returning(),
  );
  await tx
    .update(creatorChannel)
    .set({ ...measured, measuredAt: kept.measuredAt })
    .where(eq(creatorChannel.id, channelId));
  return kept;
};

/** A measurement of one of a creator's channels: kept, and made the channel's latest. */
export const measure = (
  db: Database,
  channelId: string,
  measured: ChannelMeasurement,
  by: string | null,
): Promise<Measurement> => db.transaction((tx) => measureIn(tx, channelId, measured, by));

/** A channel of a project's creator, by id. */
export const channel = async (
  db: Database,
  projectId: string,
  id: string,
): Promise<Channel | undefined> =>
  (
    await db
      .select()
      .from(creatorChannel)
      .where(and(eq(creatorChannel.projectId, projectId), eq(creatorChannel.id, id)))
      .limit(1)
  )[0];

export const measurements = (
  db: Database,
  channelIds: readonly string[],
): Promise<Measurement[]> =>
  channelIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(channelMeasurement)
        .where(inArray(channelMeasurement.channelId, [...channelIds]))
        .orderBy(desc(channelMeasurement.measuredAt));

export const note = async (
  db: Database,
  creatorId: string,
  body: string,
  by: string | null,
): Promise<Note> =>
  one(await db.insert(creatorNote).values({ creatorId, body, writtenBy: by }).returning());

export const notes = (db: Database, creatorId: string): Promise<Note[]> =>
  db
    .select()
    .from(creatorNote)
    .where(eq(creatorNote.creatorId, creatorId))
    .orderBy(desc(creatorNote.createdAt));

// ── Deals ────────────────────────────────────────────────────────────────

/** Records an approved deal, inside the approval's transaction: approved now unless said. */
export const recordDeal = async (
  tx: Transaction,
  values: DealTerms & { creatorId: string; proposalId: string | null; approvedAt?: Date },
): Promise<Deal> => one(await tx.insert(deal).values(values).returning());

/** Each creator's deals, newest first. */
export const deals = (db: Db, creatorIds: readonly string[]): Promise<Deal[]> =>
  creatorIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(deal)
        .where(inArray(deal.creatorId, [...creatorIds]))
        .orderBy(desc(deal.approvedAt));

/** A creator's deal that hasn't ended, if one runs. */
export const runningDeal = async (db: Db, creatorId: string): Promise<Deal | undefined> =>
  (
    await db
      .select()
      .from(deal)
      .where(and(eq(deal.creatorId, creatorId), ne(deal.status, "ended")))
      .limit(1)
  )[0];

/** Marks a deal active, once its code is: an approved deal only. */
export const activateDeal = async (db: Db, id: string): Promise<void> => {
  await db
    .update(deal)
    .set({ status: "active" })
    .where(and(eq(deal.id, id), eq(deal.status, "approved")));
};

/** Every deal of a project's creators, oldest first: what attribution's terms are read from. */
export const projectDeals = async (db: Database, projectId: string): Promise<Deal[]> =>
  (
    await db
      .select({ deal })
      .from(deal)
      .innerJoin(creator, eq(creator.id, deal.creatorId))
      .where(eq(creator.projectId, projectId))
      .orderBy(asc(deal.approvedAt))
  ).map((row) => row.deal);

/**
 * The deals an agent proposed in a project, newest first, each with its
 * creator and its code's status: what `deals.status` reads. Nothing about money.
 */
export const dealsProposedBy = async (db: Database, projectId: string, agentId: string) =>
  db
    .select({
      id: deal.id,
      creatorId: creator.id,
      creatorName: creator.name,
      word: creator.word,
      status: deal.status,
      approvedAt: deal.approvedAt,
      endedAt: deal.endedAt,
      codeStatus: creatorCode.status,
    })
    .from(deal)
    .innerJoin(proposal, eq(proposal.id, deal.proposalId))
    .innerJoin(creator, eq(creator.id, deal.creatorId))
    .leftJoin(creatorCode, eq(creatorCode.dealId, deal.id))
    .where(and(eq(creator.projectId, projectId), eq(proposal.proposedBy, agentId)))
    .orderBy(desc(deal.approvedAt));

/** Every creator of a project with a word: what the `campaign` source recognizes, and the check reads. */
export const words = async (
  db: Database,
  projectId: string,
): Promise<{ id: string; word: string }[]> =>
  (
    await db
      .select({ id: creator.id, word: creator.word })
      .from(creator)
      .where(and(eq(creator.projectId, projectId), sql`${creator.word} is not null`))
  ).map((row) => ({ id: row.id, word: row.word as string }));

/** The projects that have creators: what the hourly settling walks. */
export const projectsWithCreators = async (db: Database): Promise<string[]> =>
  (await db.selectDistinct({ projectId: creator.projectId }).from(creator)).map(
    (row) => row.projectId,
  );
