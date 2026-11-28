import type { StorefrontCode } from "@piggy/core";
import { listingStates } from "@piggy/listing/record";
import { sql } from "drizzle-orm";
import {
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "./columns.ts";
import { project } from "./project.ts";

export const listingState = pgEnum("listing_state", listingStates);

/** One App Store localization of a project's store page. */
export const listing = pgTable(
  "listing",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    /** core's `Locale`: `en-US`, `en-AU`, `en-GB`. */
    locale: text("locale").notNull(),
    /** The storefronts its score is read in, as ticked. */
    countries: jsonb("countries").$type<StorefrontCode[]>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique("listing_project_locale_key").on(t.projectId, t.locale)],
);

/**
 * One version of a listing's fields. A version is never edited: a change is
 * a new version, and only its `state` moves.
 */
export const listingVersion = pgTable(
  "listing_version",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listing.id, { onDelete: "cascade" }),
    /** 1, 2, 3… within its listing, in the order they were saved. */
    number: integer("number").notNull(),
    /** Validated by `@piggy/listing`'s field table on the way in. */
    fields: jsonb("fields").$type<Record<string, unknown>>().notNull(),
    note: text("note").notNull().default(""),
    state: listingState("state").notNull().default("draft"),
    createdAt: createdAt(),
  },
  (t) => [
    /** Also the index a listing's versions are read by, newest first. */
    unique("listing_version_number_key").on(t.listingId, t.number),
    /** At most one live version a listing. */
    uniqueIndex("listing_version_one_live_idx").on(t.listingId).where(sql`${t.state} = 'live'`),
  ],
);
