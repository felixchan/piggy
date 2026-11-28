import type { StorefrontCode } from "@piggy/core";
import {
  type CreatorPlatform,
  type CreatorStage,
  codeStatuses,
  creatorPlatformKeys,
  creatorStageKeys,
  dealStatuses,
  type FreePeriod,
  holdReasonKeys,
  type OutreachRamp,
  programOfferStatuses,
  type SendingWindow,
} from "@piggy/creators";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { at, createdAt, updatedAt } from "./columns.ts";
import { agent, proposal } from "./door.ts";
import { subscriberEventType } from "./ledger.ts";
import { project } from "./project.ts";

export const creatorStage = pgEnum("creator_stage", creatorStageKeys);
export const creatorPlatform = pgEnum("creator_platform", creatorPlatformKeys);
export const dealStatus = pgEnum("deal_status", dealStatuses);
export const programOfferStatus = pgEnum("program_offer_status", programOfferStatuses);
export const codeStatus = pgEnum("code_status", codeStatuses);
export const holdReason = pgEnum("hold_reason", holdReasonKeys);

/**
 * A project's creator program: one row, made with core's defaults the first
 * time it is read. Each column is one of core's `programSettings`, by the
 * same name, so the settings page and the code read the same registry.
 */
export const creatorProgram = pgTable("creator_program", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => project.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull(),
  shareBps: integer("share_bps").notNull(),
  windowMonths: integer("window_months").notNull(),
  freePeriod: text("free_period").$type<FreePeriod>().notNull(),
  appleSubscriptionId: text("apple_subscription_id"),
  androidOfferTag: text("android_offer_tag"),
  feeMenuCents: integer("fee_menu_cents").array().notNull(),
  holdDays: integer("hold_days").notNull(),
  minimumCents: integer("minimum_cents").notNull(),
  payday: integer("payday").notNull(),
  refundGraceDays: integer("refund_grace_days").notNull(),
  territories: text("territories").array().$type<StorefrontCode[]>().notNull(),
  payoutProvider: text("payout_provider").notNull(),
  /** Null: the provider's own year-end threshold. */
  taxThresholdCents: integer("tax_threshold_cents"),
  checkLagDays: integer("check_lag_days").notNull(),
  checkThresholdBps: integer("check_threshold_bps").notNull(),
  // The outbox's pacing: backfilled with core's defaults by the migration, core the only source after.
  outreachDailyCap: integer("outreach_daily_cap").notNull(),
  outreachRamp: jsonb("outreach_ramp").$type<OutreachRamp>().notNull(),
  outreachWindow: jsonb("outreach_window").$type<SendingWindow>().notNull(),
  followUpDays: integer("follow_up_days").array().notNull(),
  maxFollowUps: integer("max_follow_ups").notNull(),
  pitchReviews: integer("pitch_reviews").notNull(),
  outreachLinkHosts: text("outreach_link_hosts").array().$type<string[]>().notNull(),
  // The portal: none until set, so nothing is answered on a host no one chose.
  goHost: text("go_host").unique(),
  creatorsHost: text("creators_host").unique(),
  androidPackage: text("android_package"),
  agreementVersion: text("agreement_version"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * A person who makes things an app's audience watches. Never deleted:
 * archiving keeps the row, and the money lines stay. The word is set when a
 * deal is approved and never changes, so it is never reused in a project.
 */
export const creator = pgTable(
  "creator",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email"),
    /** Lower-case ISO 3166 alpha-2. */
    country: text("country").notNull(),
    stage: creatorStage("stage").$type<CreatorStage>().notNull().default("candidate"),
    /** Upper-case letters and digits (core's `Word`). */
    word: text("word"),
    /** The agent that found them; null for the owner. */
    foundBy: uuid("found_by").references(() => agent.id),
    /** The page their business email was published on. */
    emailSourceUrl: text("email_source_url"),
    emailFoundAt: at("email_found_at"),
    createdAt: createdAt(),
    archivedAt: at("archived_at"),
  },
  (t) => [
    uniqueIndex("creator_project_word_key").on(t.projectId, t.word),
    index("creator_project_stage_idx").on(t.projectId, t.stage),
    check("creator_word", sql`${t.word} ~ '^[A-Z0-9]{1,20}$'`),
  ],
);

/**
 * Where a creator posts: a platform and a handle, unique in the project, so
 * a creator already there is found by any of their handles. It holds the
 * latest measurement; every one is also a `channel_measurement`.
 */
export const creatorChannel = pgTable(
  "creator_channel",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creator.id, { onDelete: "cascade" }),
    /** The creator's project, so a handle is unique within it. */
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    platform: creatorPlatform("platform").$type<CreatorPlatform>().notNull(),
    handle: text("handle").notNull(),
    url: text("url").notNull(),
    followers: integer("followers"),
    /** A fraction: 0.042 is 4.2%. */
    engagement: numeric("engagement", { mode: "number" }),
    audienceCountries: text("audience_countries")
      .array()
      .$type<string[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    measuredAt: at("measured_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("creator_channel_handle_key").on(t.projectId, t.platform, sql`lower(${t.handle})`),
    index("creator_channel_creator_idx").on(t.creatorId),
  ],
);

/** Each measurement of a channel, kept, so a creator's growth can be read later. */
export const channelMeasurement = pgTable(
  "channel_measurement",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => creatorChannel.id, { onDelete: "cascade" }),
    followers: integer("followers").notNull(),
    engagement: numeric("engagement", { mode: "number" }),
    audienceCountries: text("audience_countries").array().$type<string[]>().notNull(),
    /** The agent that measured it; null for the owner. */
    measuredBy: uuid("measured_by").references(() => agent.id),
    measuredAt: at("measured_at").notNull().defaultNow(),
  },
  (t) => [index("channel_measurement_channel_idx").on(t.channelId, t.measuredAt)],
);

export const creatorNote = pgTable(
  "creator_note",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creator.id, { onDelete: "cascade" }),
    /** The agent that wrote it; null for the owner. */
    writtenBy: uuid("written_by").references(() => agent.id),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("creator_note_creator_idx").on(t.creatorId, t.createdAt)],
);

/**
 * What a creator was offered and the owner approved: the share, the window, the
 * free period and any fee. One runs at a time per creator. The creator's
 * signature of the agreement fills `accepted_at`, and no
 * code is made at Apple before it.
 */
export const deal = pgTable(
  "deal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creator.id, { onDelete: "cascade" }),
    shareBps: integer("share_bps").notNull(),
    windowMonths: integer("window_months").notNull(),
    freePeriod: text("free_period").$type<FreePeriod>().notNull(),
    feeCents: integer("fee_cents"),
    status: dealStatus("status").notNull().default("approved"),
    proposalId: uuid("proposal_id").references(() => proposal.id),
    approvedAt: at("approved_at").notNull().defaultNow(),
    acceptedAt: at("accepted_at"),
    endedAt: at("ended_at"),
  },
  (t) => [
    uniqueIndex("deal_one_running_key").on(t.creatorId).where(sql`${t.status} <> 'ended'`),
    check("deal_share", sql`${t.shareBps} between 1 and 10000`),
    check("deal_window", sql`${t.windowMonths} > 0`),
    check("deal_fee", sql`${t.feeCents} is null or ${t.feeCents} >= 0`),
  ],
);

/**
 * **The program's one Apple offer**: made by the worker once
 * the program is on and its plan is picked, with the program's free period
 * then, and named `partners`, what RevenueCat reports as `offer_code` for
 * every creator's subscriber. Kept as it was made: Piggy never switches it
 * off, and changing its terms is a new offer by the owner's hand.
 */
export const programOffer = pgTable("program_offer", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => project.id, { onDelete: "cascade" }),
  /** The Apple subscription it sits on: the program's plan when it was made. */
  product: text("product").notNull(),
  freePeriod: text("free_period").$type<FreePeriod>().notNull(),
  referenceName: text("reference_name").notNull(),
  appleOfferId: text("apple_offer_id"),
  status: programOfferStatus("status").notNull().default("making"),
  /** Apple's words when it refused. */
  error: text("error"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * **A creator's code**: their word, Apple's custom code
 * inside the program's offer, one per deal. It waits for the signature and
 * the offer, is made by the worker (`making`, then `active`), and is
 * switched off only when the deal ends (`deactivating`, then `ended`).
 */
export const creatorCode = pgTable(
  "creator_code",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dealId: uuid("deal_id")
      .notNull()
      .unique()
      .references(() => deal.id, { onDelete: "cascade" }),
    /** The deal's project: a project's codes are made in order, oldest first. */
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    appleCodeId: text("apple_code_id"),
    status: codeStatus("status").notNull().default("waiting"),
    /** Apple's words when it refused. */
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("creator_code_project_status_idx").on(t.projectId, t.status, t.createdAt)],
);

/**
 * **Whose a subscriber is,** once and for good: the creator the first
 * recognized event named, by its source. Unique per project and
 * subscriber; a row is never changed.
 */
export const attribution = pgTable(
  "attribution",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    /** The app's anonymous id. */
    subscriber: text("subscriber").notNull(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creator.id),
    /** A key of `@piggy/earnings`' attribution sources. */
    source: text("source").notNull(),
    /** The ledger event that named the creator. */
    eventId: text("event_id").notNull(),
    attributedAt: at("attributed_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("attribution_project_subscriber_key").on(t.projectId, t.subscriber),
    index("attribution_creator_idx").on(t.creatorId),
  ],
);

/**
 * **One earnings line,** written once and never changed (money is
 * append-only): an event of an attributed subscriber, its proceeds
 * and the share, in integer cents. A correction is a new line. The
 * payout fills `payout_id`.
 */
export const earning = pgTable(
  "earning",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    attributionId: uuid("attribution_id")
      .notNull()
      .references(() => attribution.id),
    /** The ledger event it came from: one line per event. */
    eventId: text("event_id").notNull(),
    type: subscriberEventType("type").notNull(),
    proceedsCents: integer("proceeds_cents").notNull(),
    shareBps: integer("share_bps").notNull(),
    amountCents: integer("amount_cents").notNull(),
    occurredAt: at("occurred_at").notNull(),
    payableAt: at("payable_at").notNull(),
    /** The payout paying it; a failed payout lets it go, and the next batch pays it. */
    payoutId: uuid("payout_id"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("earning_attribution_event_key").on(t.attributionId, t.eventId),
    index("earning_payable_idx").on(t.payableAt),
  ],
);

/** A creator's post, recorded with a Change of kind `post` whose `ref` is the post. */
export const post = pgTable(
  "post",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creator.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    platform: creatorPlatform("platform").$type<CreatorPlatform>().notNull(),
    postedOn: date("posted_on", { mode: "string" }).notNull(),
    /** The agent that found it; null for the owner. */
    foundBy: uuid("found_by").references(() => agent.id),
    createdAt: createdAt(),
  },
  (t) => [index("post_creator_idx").on(t.creatorId, t.postedOn)],
);

/** One check of a post: its disclosure, its claims, and the evidence. */
export const postCheck = pgTable(
  "post_check",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    disclosed: boolean("disclosed").notNull(),
    claimsOk: boolean("claims_ok").notNull(),
    note: text("note").notNull().default(""),
    evidenceUrl: text("evidence_url"),
    /** The agent that checked it; null for the owner. */
    checkedBy: uuid("checked_by").references(() => agent.id),
    checkedAt: at("checked_at").notNull().defaultNow(),
  },
  (t) => [index("post_check_post_idx").on(t.postId, t.checkedAt)],
);

/**
 * What is held while it is open (the payouts read it): a reason of core's
 * `holdReasons`, which says whether it holds the creator or one
 * subscriber's lines, and what it is about (a post's id; for a subscriber,
 * the attribution's id).
 */
export const hold = pgTable(
  "hold",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creator.id, { onDelete: "cascade" }),
    reason: holdReason("reason").notNull(),
    /** What it is about, such as the post's id. */
    ref: text("ref"),
    openedAt: at("opened_at").notNull().defaultNow(),
    closedAt: at("closed_at"),
  },
  (t) => [
    uniqueIndex("hold_open_key").on(t.creatorId, t.reason, t.ref).where(sql`${t.closedAt} is null`),
  ],
);
