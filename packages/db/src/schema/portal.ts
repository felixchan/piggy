import { emailKindKeys, emailStatuses } from "@piggy/mail";
import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { at, createdAt, updatedAt } from "./columns.ts";
import { creator, deal } from "./creators.ts";
import { project } from "./project.ts";

/*
 * The creators' portal: the creators' own sign-in, a second
 * Better Auth instance with tables of its own and never the owner's; the
 * agreement each signs; the code page's limits; and the email Piggy sends
 * in the app's name.
 */

/**
 * **A creator's sign-in** (Better Auth's four tables, for the portal's own
 * instance): a person by their email, signed in by a link sent there. One
 * person may be a creator of more than one project; each project's
 * creators' host keeps its own cookie, and the portal finds their creator
 * by the host's project and their email.
 */
export const creatorUser = pgTable("creator_user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const creatorSession = pgTable(
  "creator_session",
  {
    id: text("id").primaryKey(),
    expiresAt: at("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => creatorUser.id, { onDelete: "cascade" }),
  },
  (t) => [index("creator_session_user_idx").on(t.userId)],
);

export const creatorAccount = pgTable(
  "creator_account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => creatorUser.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: at("access_token_expires_at"),
    refreshTokenExpiresAt: at("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("creator_account_user_idx").on(t.userId)],
);

export const creatorVerification = pgTable(
  "creator_verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: at("expires_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("creator_verification_identifier_idx").on(t.identifier)],
);

/** The portal's auth tables, by the model names its Better Auth instance is given. */
export const creatorAuthSchema = {
  creatorUser,
  creatorSession,
  creatorAccount,
  creatorVerification,
};

/**
 * **A creator's signature of their agreement:** the deal it is for, the
 * version and the hash of the very text they read (their deal's numbers
 * filled in), the name they typed, and when. One per deal, never changed;
 * the deal's `accepted_at` is set in the same transaction.
 */
export const agreementAcceptance = pgTable("agreement_acceptance", {
  id: uuid("id").primaryKey().defaultRandom(),
  dealId: uuid("deal_id")
    .notNull()
    .unique()
    .references(() => deal.id),
  creatorId: uuid("creator_id")
    .notNull()
    .references(() => creator.id),
  version: text("version").notNull(),
  /** Core's `sha256` of the text as shown, in hex. */
  textHash: text("text_hash").notNull(),
  typedName: text("typed_name").notNull(),
  acceptedAt: at("accepted_at").notNull().defaultNow(),
});

/**
 * **The code page's counts, by limit and window:** a key (a limit's name
 * and a device's cookie, or a keyed hash of a network's address), the
 * window it counts, and when the row goes. A row is kept a day at most;
 * every count deletes what has gone, so no address's hash lasts longer.
 */
export const portalLimit = pgTable(
  "portal_limit",
  {
    key: text("key").notNull(),
    windowStart: at("window_start").notNull(),
    count: integer("count").notNull().default(0),
    expiresAt: at("expires_at").notNull(),
  },
  (t) => [
    primaryKey({ name: "portal_limit_pkey", columns: [t.key, t.windowStart] }),
    index("portal_limit_expires_idx").on(t.expiresAt),
  ],
);

export const emailKind = pgEnum("email_kind", emailKindKeys);
export const emailStatus = pgEnum("email_status", emailStatuses);

/**
 * **One email to a creator, in the app's name:** queued under its key (one
 * email per key, ever), rendered when it is queued, then sent by the
 * worker through the project's SES (its `MessageId` kept), or failed
 * with SES's words.
 */
export const email = pgTable(
  "email",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    /** Core's `emailKey`: `statement:<id>`. */
    key: text("key").notNull(),
    kind: emailKind("kind").notNull(),
    creatorId: uuid("creator_id").references(() => creator.id),
    to: text("to").notNull(),
    subject: text("subject").notNull(),
    textBody: text("text_body").notNull(),
    htmlBody: text("html_body").notNull(),
    status: emailStatus("status").notNull().default("queued"),
    /** SES's id for the message it accepted. */
    messageId: text("message_id"),
    error: text("error"),
    createdAt: createdAt(),
    sentAt: at("sent_at"),
  },
  (t) => [
    uniqueIndex("email_key").on(t.key),
    index("email_due_idx").on(t.projectId, t.createdAt).where(sql`${t.status} = 'queued'`),
  ],
);
