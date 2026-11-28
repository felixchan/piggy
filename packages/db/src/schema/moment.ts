import type { StorefrontCode } from "@piggy/core";
import { MOMENT_LEAD_MAX } from "@piggy/tool-moments";
import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt } from "./columns.ts";
import { project } from "./project.ts";

/**
 * One of a project's own dates worth a post, added by hand: the day, its
 * countries, and how many days before it the post should be ready. The
 * library's moments are worked out, never stored; these are the ones it
 * cannot know.
 */
export const moment = pgTable(
  "moment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Storefront codes, checked by core's `NewMoment` on the way in. */
    countries: text("countries").array().$type<StorefrontCode[]>().notNull(),
    date: date("date", { mode: "string" }).notNull(),
    /** The last day, when it runs longer than one. */
    until: date("until", { mode: "string" }),
    leadDays: integer("lead_days").notNull(),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [
    index("moment_project_date_idx").on(t.projectId, t.date),
    check("moment_until_after_date", sql`${t.until} is null or ${t.until} >= ${t.date}`),
    check("moment_lead_days", sql`${t.leadDays} between 0 and ${sql.raw(String(MOMENT_LEAD_MAX))}`),
    check("moment_countries", sql`cardinality(${t.countries}) > 0`),
  ],
);
