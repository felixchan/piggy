import { connectionStatuses } from "@piggy/core";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { at, createdAt, updatedAt } from "./columns.ts";
import { project } from "./project.ts";

export const connectionStatus = pgEnum("connection_status", connectionStatuses);

/**
 * One account Piggy reads for a project, of one connector kind. Its
 * settings are plain; its secret is ciphertext, sealed by `@piggy/secrets`
 * under the key `secret_version` names, and so is the secret Piggy made for
 * its webhook, where its connector has one.
 */
export const connection = pgTable(
  "connection",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** A connection belongs to a project, and goes with it. */
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    /** A connector's kind, from `@piggy/connectors`. */
    kind: text("kind").notNull(),
    /** Validated by the connector's own settings schema on the way in. */
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull(),
    /** The sealed secret; null until one is saved. */
    secret: text("secret"),
    secretVersion: integer("secret_version"),
    /**
     * The secret Piggy made for the service's webhook, sealed apart: the
     * service sends it back as its Authorization header. It outlives a new
     * key, and is replaced only when a new one is made.
     */
    webhookSecret: text("webhook_secret"),
    webhookSecretVersion: integer("webhook_secret_version"),
    status: connectionStatus("status").notNull().default("unchecked"),
    lastCheckedAt: at("last_checked_at"),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique("connection_project_kind_key").on(t.projectId, t.kind),
    index("connection_status_idx").on(t.status),
    check("connection_secret_sealed", sql`(${t.secret} is null) = (${t.secretVersion} is null)`),
    check(
      "connection_webhook_secret_sealed",
      sql`(${t.webhookSecret} is null) = (${t.webhookSecretVersion} is null)`,
    ),
  ],
);
