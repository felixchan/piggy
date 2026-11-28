import { boolean, index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "./columns.ts";
import { project } from "./project.ts";

export const watch = pgTable(
  "watch",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    toolId: text("tool_id").notNull(),
    /** One run per element at each firing; each element is valid for the tool's input schema. */
    inputs: jsonb("inputs").$type<unknown[]>().notNull(),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "set null" }),
    cron: text("cron").notNull(),
    timezone: text("timezone").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("watch_project_idx").on(t.projectId)],
);
