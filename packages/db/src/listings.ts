import { changeSources, type StorefrontCode } from "@piggy/core";
import type { ListingState } from "@piggy/listing/record";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import * as changes from "./changes.ts";
import { type Database, one } from "./client.ts";
import { listing, listingVersion } from "./schema/index.ts";

export type Listing = typeof listing.$inferSelect;
export type ListingVersion = typeof listingVersion.$inferSelect;

/** A project's listings, by locale. */
export const list = (db: Database, projectId: string): Promise<Listing[]> =>
  db.select().from(listing).where(eq(listing.projectId, projectId)).orderBy(asc(listing.locale));

export const get = async (
  db: Database,
  projectId: string,
  locale: string,
): Promise<Listing | undefined> =>
  (
    await db
      .select()
      .from(listing)
      .where(and(eq(listing.projectId, projectId), eq(listing.locale, locale)))
      .limit(1)
  )[0];

export const create = async (
  db: Database,
  values: { projectId: string; locale: string; countries: StorefrontCode[] },
): Promise<Listing> => one(await db.insert(listing).values(values).returning());

export const setCountries = async (
  db: Database,
  id: string,
  countries: StorefrontCode[],
): Promise<Listing> =>
  one(await db.update(listing).set({ countries }).where(eq(listing.id, id)).returning());

/** A listing's versions, newest first. */
export const versions = (db: Database, listingId: string): Promise<ListingVersion[]> =>
  db
    .select()
    .from(listingVersion)
    .where(eq(listingVersion.listingId, listingId))
    .orderBy(desc(listingVersion.number));

export const version = async (
  db: Database,
  listingId: string,
  id: string,
): Promise<ListingVersion | undefined> =>
  (
    await db
      .select()
      .from(listingVersion)
      .where(and(eq(listingVersion.listingId, listingId), eq(listingVersion.id, id)))
      .limit(1)
  )[0];

/**
 * Saves a new version, a draft numbered after the listing's last. The only
 * way a version's fields are written: nothing here changes them later.
 */
export const addVersion = async (
  db: Database,
  listingId: string,
  values: { fields: Record<string, unknown>; note: string },
): Promise<ListingVersion> =>
  one(
    await db
      .insert(listingVersion)
      .values({
        listingId,
        ...values,
        number: sql`(select coalesce(max(${listingVersion.number}), 0) + 1 from ${listingVersion} where ${listingVersion.listingId} = ${listingId})`,
      })
      .returning(),
  );

/**
 * Moves a version's state, and nothing else. Marking one live retires the
 * listing's live one, and records the change (`changeSources.listing`), in
 * the same transaction: at most one is live, and a version that goes live
 * is on the project's changes. Marking the live one live again records none.
 */
export const setState = (
  db: Database,
  listingId: string,
  id: string,
  state: ListingState,
  at: Date = new Date(),
): Promise<ListingVersion | undefined> =>
  db.transaction(async (tx) => {
    const [before] = await tx
      .select({ state: listingVersion.state, projectId: listing.projectId, locale: listing.locale })
      .from(listingVersion)
      .innerJoin(listing, eq(listing.id, listingVersion.listingId))
      .where(and(eq(listingVersion.listingId, listingId), eq(listingVersion.id, id)))
      .for("update");
    if (!before) return undefined;
    if (state === "live") {
      await tx
        .update(listingVersion)
        .set({ state: "retired" })
        .where(
          and(
            eq(listingVersion.listingId, listingId),
            eq(listingVersion.state, "live"),
            ne(listingVersion.id, id),
          ),
        );
    }
    const moved = one(
      await tx
        .update(listingVersion)
        .set({ state })
        .where(and(eq(listingVersion.listingId, listingId), eq(listingVersion.id, id)))
        .returning(),
    );
    if (state === "live" && before.state !== "live") {
      const live = { versionId: id, locale: before.locale, number: moved.number, note: moved.note };
      await changes.record(tx, before.projectId, changeSources.listing(live, at));
    }
    return moved;
  });
