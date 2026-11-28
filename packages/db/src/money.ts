import type { SubscriberEventType } from "@piggy/core";
import type { SubscriberHoldReason } from "@piggy/creators";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database, Transaction } from "./client.ts";
import { attribution, earning, hold, subscriberEvent } from "./schema/index.ts";

export type Attribution = typeof attribution.$inferSelect;
export type Earning = typeof earning.$inferSelect;

export interface NewAttribution {
  subscriber: string;
  creatorId: string;
  source: string;
  eventId: string;
  attributedAt: Date;
}

/**
 * Writes the attributions not yet kept: one per project and subscriber,
 * once. A subscriber already attributed keeps their row as it is. Answers
 * how many were new.
 */
export const attribute = async (
  db: Database,
  projectId: string,
  rows: readonly NewAttribution[],
): Promise<number> => {
  if (rows.length === 0) return 0;
  const written = await db
    .insert(attribution)
    .values(rows.map((row) => ({ projectId, ...row })))
    .onConflictDoNothing()
    .returning({ id: attribution.id });
  return written.length;
};

/** A project's attributions, every one, oldest first. */
export const attributions = (db: Database, projectId: string): Promise<Attribution[]> =>
  db
    .select()
    .from(attribution)
    .where(eq(attribution.projectId, projectId))
    .orderBy(asc(attribution.attributedAt));

/**
 * **Subscribers' lines held** (core's `holdReasons` of `subscriber`): one
 * open hold per attribution and reason, its `ref` the attribution's id. A
 * hold already open is left as it is. Answers how many were opened.
 */
export const holdSubscribers = async (
  db: Database,
  reason: SubscriberHoldReason,
  rows: readonly { creatorId: string; attributionId: string }[],
): Promise<number> => {
  if (rows.length === 0) return 0;
  const opened = await db
    .insert(hold)
    .values(rows.map((row) => ({ creatorId: row.creatorId, reason, ref: row.attributionId })))
    .onConflictDoNothing()
    .returning({ id: hold.id });
  return opened.length;
};

export interface NewEarning {
  attributionId: string;
  eventId: string;
  type: SubscriberEventType;
  proceedsCents: number;
  shareBps: number;
  amountCents: number;
  occurredAt: Date;
  payableAt: Date;
}

/**
 * Writes the earnings lines not yet kept: one per attribution and event,
 * once. A line already written is never changed. Answers how many were new.
 */
export const earn = async (db: Database, rows: readonly NewEarning[]): Promise<number> => {
  if (rows.length === 0) return 0;
  const written = await db
    .insert(earning)
    .values([...rows])
    .onConflictDoNothing()
    .returning({ id: earning.id });
  return written.length;
};

/** Some creators' earnings lines, oldest first, each with its creator. */
export const lines = async (
  db: Database,
  creatorIds: readonly string[],
): Promise<(Earning & { creatorId: string })[]> =>
  creatorIds.length === 0
    ? []
    : (
        await db
          .select({ earning, creatorId: attribution.creatorId })
          .from(earning)
          .innerJoin(attribution, eq(attribution.id, earning.attributionId))
          .where(inArray(attribution.creatorId, [...creatorIds]))
          .orderBy(asc(earning.occurredAt), asc(earning.eventId))
      ).map((row) => ({ ...row.earning, creatorId: row.creatorId }));

/** Each creator's counts: subscribers brought, of them how many began free, and how many paid. */
export interface CreatorCounts {
  creatorId: string;
  redemptions: number;
  trials: number;
  paying: number;
}

/**
 * Each creator's counts over the ledger: the subscribers attributed to them
 * (redemptions), those whose attributing event or a later one began a trial
 * (trials), and those with a payment line (paying). Counts only, never a
 * subscriber.
 */
export const counts = async (
  db: Database,
  projectId: string,
  creatorIds: readonly string[],
): Promise<CreatorCounts[]> => {
  if (creatorIds.length === 0) return [];
  const trialed = db
    .select({ subscriber: subscriberEvent.subscriber })
    .from(subscriberEvent)
    .where(
      and(
        eq(subscriberEvent.projectId, projectId),
        eq(subscriberEvent.type, "trial_started"),
        eq(subscriberEvent.environment, "production"),
        sql`${subscriberEvent.subscriber} = ${attribution.subscriber}`,
        sql`${subscriberEvent.occurredAt} >= ${attribution.attributedAt}`,
      ),
    );
  const paid = db
    .select({ id: earning.id })
    .from(earning)
    .where(
      and(
        eq(earning.attributionId, attribution.id),
        inArray(earning.type, ["purchased", "trial_converted", "renewed"]),
      ),
    );
  return db
    .select({
      creatorId: attribution.creatorId,
      redemptions: sql<number>`count(*)::int`,
      trials: sql<number>`(count(*) filter (where exists ${trialed}))::int`,
      paying: sql<number>`(count(*) filter (where exists ${paid}))::int`,
    })
    .from(attribution)
    .where(
      and(eq(attribution.projectId, projectId), inArray(attribution.creatorId, [...creatorIds])),
    )
    .groupBy(attribution.creatorId);
};

/** A project's unpaid lines, oldest first, each with its creator: what the month's batch reads. */
export const unpaid = async (
  db: Database,
  projectId: string,
): Promise<(Earning & { creatorId: string })[]> =>
  (
    await db
      .select({ earning, creatorId: attribution.creatorId })
      .from(earning)
      .innerJoin(attribution, eq(attribution.id, earning.attributionId))
      .where(and(eq(attribution.projectId, projectId), isNull(earning.payoutId)))
      .orderBy(asc(earning.occurredAt), asc(earning.eventId))
  ).map((row) => ({ ...row.earning, creatorId: row.creatorId }));

/** Some lines, by id: what a batch's approval sums its statements from. */
export const byIds = (db: Database | Transaction, ids: readonly string[]): Promise<Earning[]> =>
  ids.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(earning)
        .where(inArray(earning.id, [...ids]));
