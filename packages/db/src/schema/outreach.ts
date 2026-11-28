import {
  messageAuthors,
  messageDirections,
  messageKindKeys,
  messageStatuses,
  replyClassKeys,
  suppressionReasonKeys,
  threadStatuses,
} from "@piggy/outreach";
import { sql } from "drizzle-orm";
import { check, index, pgEnum, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { at, createdAt } from "./columns.ts";
import { connection } from "./connection.ts";
import { creator } from "./creators.ts";
import { agent } from "./door.ts";
import { project } from "./project.ts";

export const threadStatus = pgEnum("thread_status", threadStatuses);
export const messageDirection = pgEnum("message_direction", messageDirections);
export const messageAuthor = pgEnum("message_author", messageAuthors);
export const messageKind = pgEnum("message_kind", messageKindKeys);
export const messageStatus = pgEnum("message_status", messageStatuses);
export const replyClass = pgEnum("reply_class", replyClassKeys);
export const suppressionReason = pgEnum("suppression_reason", suppressionReasonKeys);

/**
 * A conversation with one creator at one address, through the project's
 * mailbox: opened by a pitch, `replied` once they write, `closed` by a
 * suppression. Its Gmail thread id is kept from the first send.
 */
export const thread = pgTable(
  "thread",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creator.id, { onDelete: "cascade" }),
    /** The mailbox it goes through; a removed connection leaves the thread and its messages. */
    connectionId: uuid("connection_id").references(() => connection.id, { onDelete: "set null" }),
    /** The creator's address when the thread began: every message of it goes there. */
    address: text("address").notNull(),
    subject: text("subject").notNull(),
    gmailThreadId: text("gmail_thread_id"),
    status: threadStatus("status").notNull().default("open"),
    createdAt: createdAt(),
  },
  (t) => [
    index("thread_project_created_idx").on(t.projectId, t.createdAt),
    index("thread_creator_idx").on(t.creatorId, t.createdAt),
    uniqueIndex("thread_gmail_key")
      .on(t.connectionId, t.gmailThreadId)
      .where(sql`${t.gmailThreadId} is not null`),
  ],
);

/**
 * One message of a thread. Piggy's own (`out`) are queued for the
 * recipient's window, then sent or failed, and kept as they went: the
 * first line, the agent's words and the footer. The creator's (`in`) are
 * received from the mailbox, and an agent may sort them (`class`).
 */
export const message = pgTable(
  "message",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => thread.id, { onDelete: "cascade" }),
    direction: messageDirection("direction").notNull(),
    author: messageAuthor("author").notNull(),
    /** The agent that wrote it, for an agent's message. */
    agentId: uuid("agent_id").references(() => agent.id),
    /** What an outgoing message is: a pitch, a follow-up, a reply. */
    kind: messageKind("kind"),
    subject: text("subject").notNull(),
    /** Plain text, as sent or as received. */
    body: text("body").notNull(),
    status: messageStatus("status").notNull(),
    /** When an outgoing message may go: the recipient's next window. */
    scheduledFor: at("scheduled_for"),
    /** When it went, or when it was received. */
    sentAt: at("sent_at"),
    gmailMessageId: text("gmail_message_id"),
    /** The RFC 822 `Message-ID`, as it is written, with its angle brackets. */
    rfc822MessageId: text("rfc822_message_id"),
    /** The unsubscribe link in its footer and its List-Unsubscribe header. */
    unsubscribeUrl: text("unsubscribe_url"),
    /** Google's words when it refused, or the rule's when it was stopped. */
    error: text("error"),
    /** How an agent sorted an incoming message. */
    class: replyClass("class"),
    createdAt: createdAt(),
  },
  (t) => [
    index("message_thread_idx").on(t.threadId, t.createdAt),
    index("message_due_idx").on(t.status, t.scheduledFor),
    uniqueIndex("message_gmail_key")
      .on(t.threadId, t.gmailMessageId)
      .where(sql`${t.gmailMessageId} is not null`),
    index("message_rfc822_idx").on(t.rfc822MessageId),
    check("message_outgoing_kind", sql`(${t.direction} = 'out') = (${t.kind} is not null)`),
  ],
);

/**
 * **An address that never hears from Piggy again,** in a project: kept
 * only as the sha256 of the address lower-cased and trimmed, with why and
 * what it was about. Never deleted.
 */
export const suppression = pgTable(
  "suppression",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    addressHash: text("address_hash").notNull(),
    reason: suppressionReason("reason").notNull(),
    /** The message it came from, or was about. */
    messageId: uuid("message_id").references(() => message.id, { onDelete: "set null" }),
    at: at("at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("suppression_project_address_key").on(t.projectId, t.addressHash)],
);

/**
 * What the outbox keeps of a mailbox: the history id its reading reached,
 * and whether it is paused (by a complaint, until the owner unpauses it).
 * One row per gmail connection, made the first time it is read or paused.
 */
export const mailbox = pgTable("mailbox", {
  connectionId: uuid("connection_id")
    .primaryKey()
    .references(() => connection.id, { onDelete: "cascade" }),
  historyId: text("history_id"),
  readAt: at("read_at"),
  pausedAt: at("paused_at"),
  /** Why, in one line: the complaint that paused it. */
  pausedReason: text("paused_reason"),
});
