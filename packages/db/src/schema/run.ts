import { runStatuses, runTriggers } from "@piggy/core";
import { desc, sql } from "drizzle-orm";
import { index, integer, jsonb, pgEnum, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { at } from "./columns.ts";
import { project } from "./project.ts";
import { watch } from "./watch.ts";

export const runStatus = pgEnum("run_status", runStatuses);
export const runTrigger = pgEnum("run_trigger", runTriggers);

export const run = pgTable(
  "run",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    toolId: text("tool_id").notNull(),
    toolVersion: integer("tool_version").notNull(),
    input: jsonb("input").notNull(),
    /** sha256 of `tool_id@tool_version:canonicalJson(input)`: runs with one key compare. */
    inputKey: text("input_key").notNull(),
    /** Null until the run succeeds. */
    output: jsonb("output"),
    status: runStatus("status").notNull().default("queued"),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    trigger: runTrigger("trigger").notNull(),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "set null" }),
    /** Deleting a watch keeps its runs; they simply lose the link. */
    watchId: uuid("watch_id").references(() => watch.id, { onDelete: "set null" }),
    queuedAt: at("queued_at").notNull().defaultNow(),
    startedAt: at("started_at"),
    finishedAt: at("finished_at"),
  },
  (t) => [
    index("run_input_key_idx").on(t.inputKey, t.queuedAt),
    index("run_queued_at_idx").on(desc(t.queuedAt), desc(t.id)),
    index("run_project_idx").on(t.projectId),
    index("run_watch_idx").on(t.watchId, t.queuedAt),
    /** A run's cell, newest first: what `latestPerCell` reads, the term lower-cased. */
    index("run_cell_idx").on(
      t.toolId,
      sql`lower(${t.input}->>'term')`,
      sql`(${t.input}->>'country')`,
      desc(t.queuedAt),
      desc(t.id),
    ),
  ],
);
