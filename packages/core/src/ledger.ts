import { z } from "zod";
import { canonicalJson } from "./canonical-json.ts";
import { Day } from "./day.ts";
import { Dimension, MetricKey } from "./metric.ts";
import { sha256 } from "./sha256.ts";

/** What can happen to one anonymous subscriber. */
export const subscriberEventTypes = [
  "trial_started",
  "trial_converted",
  "trial_cancelled",
  "purchased",
  "renewed",
  "cancelled",
  "uncancelled",
  "expired",
  "billing_issue",
  "refunded",
  "product_changed",
] as const;
export const SubscriberEventType = z.enum(subscriberEventTypes);
export type SubscriberEventType = (typeof subscriberEventTypes)[number];

/**
 * Which kind of period a payment or a trial is for. RevenueCat names five
 * (its webhook's `period_type`): a promotional period is one it granted,
 * and a prepaid one a plan paid ahead that does not renew.
 */
export const subscriptionPeriods = ["trial", "intro", "normal", "promotional", "prepaid"] as const;
export const SubscriptionPeriod = z.enum(subscriptionPeriods);
export type SubscriptionPeriod = (typeof subscriptionPeriods)[number];

/** Where an event happened. The arithmetic counts `production` only, unless asked. */
export const environments = ["production", "sandbox"] as const;
export const Environment = z.enum(environments);
export type Environment = (typeof environments)[number];

/** A fact's dims: each a dimension of the registry, each a non-empty text. */
export const Dims = z.partialRecord(Dimension, z.string().min(1));
export type Dims = z.infer<typeof Dims>;

/** The key a fact's dims are unique by: sha256 of their canonical JSON. */
export const dimsKey = (dims: Dims): Promise<string> => sha256(canonicalJson(dims));

/** A number a source reports for a day. Its unit is its metric's. */
export const FactRow = z.object({
  kind: z.literal("fact"),
  metric: MetricKey,
  day: Day,
  dims: Dims.default({}),
  value: z.number().finite(),
});

/**
 * One thing that happened to one anonymous subscriber. Nothing else about
 * the person: no email, no name, no device.
 */
export const EventRow = z.object({
  kind: z.literal("event"),
  /** The source's own id: one happening, one row, however often it is seen. */
  eventId: z.string().min(1),
  /** The app's anonymous id for the subscriber. */
  subscriber: z.string().min(1),
  type: SubscriberEventType,
  product: z.string().min(1).nullable().default(null),
  period: SubscriptionPeriod.nullable().default(null),
  /** What it paid, in the project's currency as the source reports it; negative for a refund. */
  price: z.number().finite().nullable().default(null),
  /**
   * What the store paid the app for it, in the project's currency as the
   * source reports or computes it: the price less the store's commission
   * and the tax. Negative for a refund; null when the source doesn't say.
   */
  proceeds: z.number().finite().nullable().default(null),
  country: z.string().min(1).nullable().default(null),
  store: z.string().min(1).nullable().default(null),
  environment: Environment,
  occurredAt: z.date(),
  /** When the period it opens ends (a trial, a month, a year); null when the source doesn't say. */
  expiresAt: z.date().nullable().default(null),
  /** The store's offer it redeemed, as the source names it (Apple's offer reference name), or null. */
  offer: z.string().min(1).nullable().default(null),
  /**
   * The creator's word the app recorded for the subscriber, lower-cased and
   * trimmed, or null. It names a creator, never the subscriber.
   */
  campaign: z.string().trim().toLowerCase().min(1).nullable().default(null),
});

/**
 * What a later sighting of an event may fill in, where the ledger holds
 * null: the daily import can see a payment before the webhook brings its
 * offer. Nothing else of a stored event ever changes.
 */
export const fillableEventFields = [
  "proceeds",
  "offer",
  "campaign",
] as const satisfies readonly (keyof z.output<typeof EventRow>)[];

/** What an importer yields: a fact, or a subscriber's event. */
export const LedgerRow = z.discriminatedUnion("kind", [FactRow, EventRow]);
export type LedgerRow = z.input<typeof LedgerRow>;
/** A row once checked, its defaults filled. */
export type CheckedRow = z.output<typeof LedgerRow>;
export type CheckedFact = Extract<CheckedRow, { kind: "fact" }>;
export type CheckedEvent = Extract<CheckedRow, { kind: "event" }>;

/** A fact as the ledger holds it and the arithmetic reads it. */
export interface Fact {
  source: string;
  metric: MetricKey;
  day: string;
  dims: Dims;
  value: number;
}

/** A subscriber's event as the ledger holds it and the arithmetic reads it. */
export type SubscriberEvent = Omit<CheckedEvent, "kind"> & { source: string };
