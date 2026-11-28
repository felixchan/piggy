import { type ChangeKind, changeKinds, type ExperimentFilter, experimentRates } from "@piggy/core";
import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt } from "./columns.ts";
import { project } from "./project.ts";

export const changeKind = pgEnum("change_kind", changeKinds);
export const experimentRate = pgEnum("experiment_rate", experimentRates);

/**
 * Something done to a project on a day that could move its numbers: added
 * by hand, or recorded by Piggy itself (`changeSources`), pointing at what
 * it was by `ref`.
 */
export const change = pgTable(
  "change",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    kind: changeKind("kind").$type<ChangeKind>().notNull(),
    title: text("title").notNull(),
    note: text("note").notNull().default(""),
    /** What it points at, such as a listing version's id; null by hand. */
    ref: text("ref"),
    createdAt: createdAt(),
  },
  (t) => [
    index("change_project_day_idx").on(t.projectId, t.day),
    /** What an experiment's own project and change point at together. */
    unique("change_project_id_key").on(t.projectId, t.id),
  ],
);

/**
 * A question asked of one change: did the rate it should move go up, down,
 * or can't we tell yet. Its answer is computed from the ledger each time,
 * never stored. A change can't be removed while an experiment points at it.
 */
export const experiment = pgTable(
  "experiment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    changeId: uuid("change_id").notNull(),
    question: text("question").notNull(),
    rate: experimentRate("rate").notNull(),
    /** The length of each side. */
    days: integer("days").notNull().default(14),
    /** Days left out from the change's day on. */
    settle: integer("settle").notNull().default(2),
    /** One dimension's value, checked by core's `NewExperiment` on the way in. */
    filter: jsonb("filter").$type<ExperimentFilter>(),
    createdAt: createdAt(),
  },
  (t) => [
    /** Its change, in its own project. No action on delete: removing the change is refused. */
    foreignKey({
      name: "experiment_change_fk",
      columns: [t.projectId, t.changeId],
      foreignColumns: [change.projectId, change.id],
    }),
    index("experiment_change_idx").on(t.changeId),
    check("experiment_days", sql`${t.days} > 0`),
    check("experiment_settle", sql`${t.settle} >= 0`),
  ],
);
