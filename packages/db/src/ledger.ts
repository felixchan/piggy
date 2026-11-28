import {
  type CheckedEvent,
  type CheckedFact,
  type CheckedRow,
  type Day,
  dimsKey,
  type Fact,
  fillableEventFields,
  type MetricKey,
  type SubscriberEvent,
} from "@piggy/core";
import { and, asc, eq, exists, gte, inArray, isNull, lte, max, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database, Transaction } from "./client.ts";
import { fact, subscriberEvent } from "./schema/index.ts";

/** Where a batch of rows came from: the project, the source, and the import writing them. */
export interface Provenance {
  projectId: string;
  source: string;
  importId: string;
}

const factValues = async (from: Provenance, facts: readonly CheckedFact[]) => {
  // One row per key: within one statement, the last of a repeated key wins.
  const byKey = new Map<string, typeof fact.$inferInsert>();
  for (const row of facts) {
    const key = await dimsKey(row.dims);
    byKey.set(`${row.metric}|${row.day}|${key}`, {
      ...from,
      metric: row.metric,
      day: row.day,
      dims: row.dims,
      dimsKey: key,
      value: row.value,
    });
  }
  return [...byKey.values()];
};

/**
 * One row per event id. Within one statement a repeated id is read as a
 * later sighting, as across statements (`fillIn`): the first stands, and a
 * later one only fills what it left null.
 */
const eventValues = (from: Provenance, events: readonly CheckedEvent[]) => {
  const byId = new Map<string, typeof subscriberEvent.$inferInsert>();
  for (const { kind: _kind, ...event } of events) {
    const first = byId.get(event.eventId);
    const filled = first
      ? Object.fromEntries(fillableEventFields.map((f) => [f, first[f] ?? event[f]]))
      : {};
    byId.set(event.eventId, { ...from, ...event, ...first, ...filled });
  }
  return [...byId.values()];
};

/** The stored event's column of each field a later sighting may fill, and the new row's value of it. */
const fillable = fillableEventFields.map((field) => {
  const column = subscriberEvent[field];
  return { field, column, offered: sql`excluded.${sql.identifier(column.name)}` };
});

/**
 * **A later sighting fills what an earlier one lacked** (`fillableEventFields`):
 * each such field takes the new row's value only where the stored one is
 * null. The row is touched only when one of them is, so a sighting that
 * adds nothing writes nothing.
 */
const fillIn = {
  set: Object.fromEntries(
    fillable.map(({ field, column, offered }) => [field, sql`coalesce(${column}, ${offered})`]),
  ),
  setWhere: or(
    ...fillable.map(({ column, offered }) => and(isNull(column), sql`${offered} is not null`)),
  ),
};

/**
 * Writes one batch in one transaction: facts upserted (a fact imported
 * again takes the new value and the new import's id), events inserted, an
 * event already held only filled in where it lacked a field (`fillIn`).
 * Returns how many rows it wrote or filled. What an import leaves out of a
 * day is removed only when it succeeds (`supersede`).
 */
export const writeBatch = async (
  db: Database,
  from: Provenance,
  rows: readonly CheckedRow[],
): Promise<number> => {
  const facts = await factValues(
    from,
    rows.filter((row): row is CheckedFact => row.kind === "fact"),
  );
  const events = eventValues(
    from,
    rows.filter((row): row is CheckedEvent => row.kind === "event"),
  );
  return db.transaction(async (tx) => {
    const upserted =
      facts.length === 0
        ? []
        : await tx
            .insert(fact)
            .values(facts)
            .onConflictDoUpdate({
              target: [fact.projectId, fact.source, fact.metric, fact.day, fact.dimsKey],
              set: {
                dims: sql`excluded.dims`,
                value: sql`excluded.value`,
                importId: sql`excluded.import_id`,
              },
            })
            .returning({ day: fact.day });
    const inserted =
      events.length === 0
        ? []
        : await tx
            .insert(subscriberEvent)
            .values(events)
            .onConflictDoUpdate({
              target: [subscriberEvent.projectId, subscriberEvent.source, subscriberEvent.eventId],
              ...fillIn,
            })
            .returning({ eventId: subscriberEvent.eventId });
    return upserted.length + inserted.length;
  });
};

/** The facts an import wrote, to find each source, metric and day it wrote for. */
const written = alias(fact, "written");

/**
 * **An import replaces each (source, metric, day) it writes.** Inside the
 * transaction that marks it succeeded (`imports.succeed`), every fact of
 * its project and source, of a metric and day it wrote a fact for, that it
 * didn't write is removed: a row its source has dropped since (a corrected
 * report, a row now under a privacy threshold) leaves the ledger. A metric
 * or day it wrote nothing for is left alone, so a day the source hasn't
 * delivered yet keeps what it had. Events are never touched. Returns how
 * many facts it removed.
 */
export const supersede = async (tx: Transaction, from: Provenance): Promise<number> => {
  const removed = await tx
    .delete(fact)
    .where(
      and(
        eq(fact.projectId, from.projectId),
        eq(fact.source, from.source),
        ne(fact.importId, from.importId),
        exists(
          tx
            .select({ one: sql`1` })
            .from(written)
            .where(
              and(
                eq(written.importId, from.importId),
                eq(written.projectId, fact.projectId),
                eq(written.source, fact.source),
                eq(written.metric, fact.metric),
                eq(written.day, fact.day),
              ),
            ),
        ),
      ),
    )
    .returning({ day: fact.day });
  return removed.length;
};

/** A project's facts over some days, both included, of some metrics or of all. */
export const facts = (
  db: Database,
  projectId: string,
  range: { from: Day; until: Day; metrics?: readonly MetricKey[] },
): Promise<Fact[]> =>
  db
    .select({
      source: fact.source,
      metric: sql<MetricKey>`${fact.metric}`,
      day: fact.day,
      dims: fact.dims,
      value: fact.value,
    })
    .from(fact)
    .where(
      and(
        eq(fact.projectId, projectId),
        gte(fact.day, range.from),
        lte(fact.day, range.until),
        range.metrics === undefined ? undefined : inArray(fact.metric, [...range.metrics]),
      ),
    )
    .orderBy(asc(fact.day));

/** Each source's days with a fact in a range, both included: what the ledger has, day by day. */
export const daysBySource = (
  db: Database,
  projectId: string,
  range: { from: Day; until: Day },
): Promise<{ source: string; day: Day }[]> =>
  db
    .selectDistinct({ source: fact.source, day: fact.day })
    .from(fact)
    .where(
      and(eq(fact.projectId, projectId), gte(fact.day, range.from), lte(fact.day, range.until)),
    )
    .orderBy(asc(fact.source), asc(fact.day));

/** Each source's latest day with a fact: the last day the ledger has from it. */
export const lastDayBySource = async (
  db: Database,
  projectId: string,
): Promise<{ source: string; day: Day }[]> =>
  (
    await db
      .select({ source: fact.source, day: max(fact.day) })
      .from(fact)
      .where(eq(fact.projectId, projectId))
      .groupBy(fact.source)
  ).flatMap(({ source, day }) => (day === null ? [] : [{ source, day }]));

/** A project's subscriber events up to a moment, oldest first: every environment. */
export const events = (
  db: Database,
  projectId: string,
  range: { until: Date },
): Promise<SubscriberEvent[]> =>
  db
    .select({
      source: subscriberEvent.source,
      eventId: subscriberEvent.eventId,
      subscriber: subscriberEvent.subscriber,
      type: subscriberEvent.type,
      product: subscriberEvent.product,
      period: subscriberEvent.period,
      price: subscriberEvent.price,
      proceeds: subscriberEvent.proceeds,
      country: subscriberEvent.country,
      store: subscriberEvent.store,
      environment: subscriberEvent.environment,
      occurredAt: subscriberEvent.occurredAt,
      expiresAt: subscriberEvent.expiresAt,
      offer: subscriberEvent.offer,
      campaign: subscriberEvent.campaign,
    })
    .from(subscriberEvent)
    .where(
      and(eq(subscriberEvent.projectId, projectId), lte(subscriberEvent.occurredAt, range.until)),
    )
    .orderBy(asc(subscriberEvent.occurredAt));
