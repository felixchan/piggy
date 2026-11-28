import { CAMPAIGN_TOKEN_MAX, linkChannelKeys } from "@piggy/links";
import { sql } from "drizzle-orm";
import { check, pgEnum, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { at, createdAt } from "./columns.ts";
import { project } from "./project.ts";

export const linkChannel = pgEnum("link_channel", linkChannelKeys);

/**
 * One place that points to the App Store for a project, with its own
 * campaign token. A link is archived, never deleted, and its token is
 * never changed or given to another: the store's counts by token stay
 * whole.
 */
export const link = pgTable(
  "link",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    channel: linkChannel("channel").notNull(),
    /** What the owner calls it. */
    name: text("name").notNull(),
    /** The campaign token, the link's `ct`: made by `@piggy/links` once. */
    campaign: text("campaign").notNull(),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
    archivedAt: at("archived_at"),
  },
  (t) => [
    /** Archived links keep theirs: a token is never given twice. */
    unique("link_project_campaign_key").on(t.projectId, t.campaign),
    check(
      "link_campaign_token",
      sql`${t.campaign} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${t.campaign}) <= ${sql.raw(String(CAMPAIGN_TOKEN_MAX))}`,
    ),
  ],
);
