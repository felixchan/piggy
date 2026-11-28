import type { ProjectContext, ProjectHue, Theme } from "@piggy/core";
import { jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "./columns.ts";

export const project = pgTable("project", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  /** A key of core's `projectHues`. */
  hue: text("hue").$type<ProjectHue>().notNull(),
  /** Validated by core's `ProjectContext` on the way in. */
  context: jsonb("context").$type<ProjectContext>().notNull(),
  /** The creators' portal's look, read from the app's own site (core's `Theme`); none until the seed sets it. */
  theme: jsonb("theme").$type<Theme>(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});
