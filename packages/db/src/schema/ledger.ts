import {
  type Dims,
  environments,
  importStatuses,
  importTriggers,
  subscriberEventTypes,
  subscriptionPeriods,
} from "@piggy/core";
import { desc } from "drizzle-orm";
import {
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { at } from "./columns.ts";
import { project } from "./project.ts";

export const importStatus = pgEnum("import_status", importStatuses);
export const importTrigger = pgEnum("import_trigger", importTriggers);
export const subscriberEventType = pgEnum("subscriber_event_type", subscriberEventTypes);
export const subscriptionPeriod = pgEnum("subscription_period", subscriptionPeriods);
export const environment = pgEnum("environment", environments);

/**
 * One import of one source for a project: the days it asked for, what began
 * it, and how it went. Every ledger row names the import that wrote it.
 */
export const ledgerImport = pgTable(
  "import",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    /** A connector's kind, from `@piggy/connectors`. */
    source: text("source").notNull(),
    windowFrom: date("window_from", { mode: "string" }).notNull(),
    windowUntil: date("window_until", { mode: "string" }).notNull(),
    trigger: importTrigger("trigger").notNull(),
    status: importStatus("status").notNull().default("queued"),
    rowsWritten: integer("rows_written").notNull().default(0),
    error: text("error"),
    queuedAt: at("queued_at").notNull().defaultNow(),
    startedAt: at("started_at"),
    finishedAt: at("finished_at"),
  },
  (t) => [index("import_project_source_idx").on(t.projectId, t.source, desc(t.queuedAt))],
);

/**
 * A number a source reports for a day, unique on its project, source,
 * metric, day and dims: an import upserts, so re-importing a day replaces it.
 */
export const fact = pgTable(
  "fact",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    /** A key of core's metric registry. */
    metric: text("metric").notNull(),
    /** In the metric's reporting zone. */
    day: date("day", { mode: "string" }).notNull(),
    dims: jsonb("dims").$type<Dims>().notNull(),
    /** sha256 of `canonicalJson(dims)`. */
    dimsKey: text("dims_key").notNull(),
    value: numeric("value", { mode: "number" }).notNull(),
    importId: uuid("import_id")
      .notNull()
      .references(() => ledgerImport.id),
  },
  (t) => [
    primaryKey({
      name: "fact_pkey",
      columns: [t.projectId, t.source, t.metric, t.day, t.dimsKey],
    }),
    index("fact_project_metric_day_idx").on(t.projectId, t.metric, t.day),
  ],
);

/**
 * One thing that happened to one anonymous subscriber, unique on its
 * project, source and the source's own id: a later sighting only fills in
 * what the first left null (`fillableEventFields`). Nothing else about the
 * person is kept.
 */
export const subscriberEvent = pgTable(
  "subscriber_event",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    eventId: text("event_id").notNull(),
    /** The app's anonymous id. */
    subscriber: text("subscriber").notNull(),
    type: subscriberEventType("type").notNull(),
    product: text("product"),
    period: subscriptionPeriod("period"),
    price: numeric("price", { mode: "number" }),
    /** What the store paid the app, in US dollars; a later sighting fills it where null. */
    proceeds: numeric("proceeds", { mode: "number" }),
    country: text("country"),
    store: text("store"),
    environment: environment("environment").notNull(),
    occurredAt: at("occurred_at").notNull(),
    /** When the period the event opens ends, where the source says. */
    expiresAt: at("expires_at"),
    /** The store's offer redeemed (Apple's reference name); a later sighting fills it where null. */
    offer: text("offer"),
    /** The creator's word the app recorded; a later sighting fills it where null. */
    campaign: text("campaign"),
    receivedAt: at("received_at").notNull().defaultNow(),
    importId: uuid("import_id")
      .notNull()
      .references(() => ledgerImport.id),
  },
  (t) => [
    primaryKey({ name: "subscriber_event_pkey", columns: [t.projectId, t.source, t.eventId] }),
    index("subscriber_event_project_occurred_idx").on(t.projectId, t.occurredAt),
  ],
);
