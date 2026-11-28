import { inviteStatuses, payoutStatuses } from "@piggy/creators";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { at, createdAt, updatedAt } from "./columns.ts";
import { creator } from "./creators.ts";
import { proposal } from "./door.ts";
import { project } from "./project.ts";

export const inviteStatus = pgEnum("invite_status", inviteStatuses);
export const payoutStatus = pgEnum("payout_status", payoutStatuses);

/**
 * **A creator as the program's payout provider pays them:** their invite
 * to the provider's own onboarding (where they enter their bank details
 * and their tax form), the provider's recipient once it is complete, how
 * they're paid (a method of the provider's declaration), and when their
 * tax form was put on file and runs out. One per creator; a fresh invite
 * replaces the last. Piggy never holds a bank detail or a tax id.
 */
export const payee = pgTable("payee", {
  id: uuid("id").primaryKey().defaultRandom(),
  creatorId: uuid("creator_id")
    .notNull()
    .unique()
    .references(() => creator.id, { onDelete: "cascade" }),
  /** The provider's invite, once the worker has made it. */
  inviteId: text("invite_id"),
  onboardingUrl: text("onboarding_url"),
  inviteStatus: inviteStatus("invite_status").notNull().default("asked"),
  /** The provider's recipient, once the invite is complete. */
  recipientId: text("recipient_id"),
  paymentMethod: text("payment_method").notNull(),
  taxFormOnFileAt: at("tax_form_on_file_at"),
  /** When the provider's tax form runs out (three years on, for some); none for one that doesn't. */
  taxFormExpiresAt: at("tax_form_expires_at"),
  /** The provider's words, when making the invite failed. */
  error: text("error"),
  /**
   * Whether the provider emails the creator the invite itself: the
   * owner's own invite does; the creator's signature and their own "Change
   * bank details" don't, since the portal shows the link.
   */
  sendEmail: boolean("send_email").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * **One creator's payout for one month,** approved in the month's batch
 * and sent by the worker: one per creator per period, and one provider
 * idempotency key per payout (`payout:<id>`), so nothing is ever paid
 * twice. Money is integer cents. Its lines carry its id while it pays
 * them; a failed payout lets them go.
 */
export const payout = pgTable(
  "payout",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creator.id),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    /** The batch's month, `YYYY-MM`, in the owner's zone. */
    period: text("period").notNull(),
    amountCents: integer("amount_cents").notNull(),
    paymentMethod: text("payment_method").notNull(),
    status: payoutStatus("status").notNull().default("approved"),
    /** The provider's approval-queue request, for a method sent by approval. */
    requestId: text("request_id"),
    transactionId: text("transaction_id"),
    /** The provider's words, when it failed. */
    error: text("error"),
    /** The `payout_batch` proposal that approved it. */
    proposalId: uuid("proposal_id").references(() => proposal.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    sentAt: at("sent_at"),
  },
  (t) => [
    uniqueIndex("payout_creator_period_key").on(t.creatorId, t.period),
    index("payout_project_status_idx").on(t.projectId, t.status),
    check("payout_amount", sql`${t.amountCents} > 0`),
    check("payout_period", sql`${t.period} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  ],
);

/**
 * **A creator's statement for one batch:** the lines it pays summed by
 * type, the amount, and its payout. Written with the payout; the portal
 * sends it and shows it (`sent_at`).
 */
export const statement = pgTable(
  "statement",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creator.id),
    payoutId: uuid("payout_id")
      .notNull()
      .unique()
      .references(() => payout.id),
    period: text("period").notNull(),
    /** The payment lines' sum. */
    paymentsCents: integer("payments_cents").notNull(),
    /** The refund lines' sum: zero or less. */
    refundsCents: integer("refunds_cents").notNull(),
    amountCents: integer("amount_cents").notNull(),
    lines: integer("lines").notNull(),
    createdAt: createdAt(),
    /** When it was sent to the creator. */
    sentAt: at("sent_at"),
  },
  (t) => [
    index("statement_creator_idx").on(t.creatorId, t.createdAt),
    check("statement_sums", sql`${t.paymentsCents} + ${t.refundsCents} = ${t.amountCents}`),
  ],
);
