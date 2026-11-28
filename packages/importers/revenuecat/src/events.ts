import {
  DeliveryRefused,
  type Environment,
  type LedgerRow,
  type Received,
  type SubscriberEventType,
  type SubscriptionPeriod,
} from "@piggy/core";
import { minus, times, toCents, toDollars } from "@piggy/earnings";
import { z } from "zod";

/** RevenueCat's `period_type`, as the ledger names it. */
const periods = {
  TRIAL: "trial",
  INTRO: "intro",
  NORMAL: "normal",
  PROMOTIONAL: "promotional",
  PREPAID: "prepaid",
} as const satisfies Record<string, SubscriptionPeriod>;

/** RevenueCat's `environment`, as the ledger names it. */
const environments = {
  PRODUCTION: "production",
  SANDBOX: "sandbox",
} as const satisfies Record<string, Environment>;

const keysOf = <T extends object>(table: T) => Object.keys(table) as [keyof T & string];

/**
 * A webhook delivery: `{ api_version, event }`. Only the event's id and
 * type are read before its type is known to be kept (RevenueCat's "Event
 * Types and Fields" page, read 2026-10-30).
 */
const Delivery = z.object({ event: z.object({ id: z.string().min(1), type: z.string().min(1) }) });

/**
 * A share of the price as RevenueCat gives it: a fraction from 0 to 1. A
 * percent where a fraction belongs (15 for 0.15) refuses the delivery,
 * never passes silently.
 */
const Fraction = z.number().min(0).max(1);

/**
 * The subscriber's attributes: **`$campaign` and no other**. It
 * names the creator whose word the app recorded, never the subscriber.
 * zod drops every other attribute before anything is read.
 */
const Attributes = z.object({ $campaign: z.object({ value: z.string().nullish() }).nullish() });

/**
 * The fields of a subscription lifecycle event that the ledger keeps, and
 * nothing else: of `subscriber_attributes` only `$campaign`, no `aliases`,
 * no `original_app_user_id`. zod drops every key not named here. "Always"
 * fields may still be null, so only what a row cannot do without is
 * required. `takehome_percentage` is deprecated, and not read.
 */
const LifecycleEvent = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  event_timestamp_ms: z.number(),
  app_user_id: z.string().min(1),
  product_id: z.string().min(1).nullish(),
  period_type: z.enum(keysOf(periods)).nullish(),
  purchased_at_ms: z.number().nullish(),
  expiration_at_ms: z.number().nullish(),
  environment: z.enum(keysOf(environments)),
  transaction_id: z.string().min(1).nullish(),
  country_code: z.string().min(1).nullish(),
  store: z.string().min(1).nullish(),
  price: z.number().nullish(),
  tax_percentage: Fraction.nullish(),
  commission_percentage: Fraction.nullish(),
  offer_code: z.string().min(1).nullish(),
  subscriber_attributes: Attributes.nullish(),
  is_trial_conversion: z.boolean().nullish(),
  cancel_reason: z.string().nullish(),
});
export type LifecycleEvent = z.output<typeof LifecycleEvent>;

/** The fields a rule may look at. */
type Conditions = Partial<
  Pick<LifecycleEvent, "period_type" | "price" | "is_trial_conversion" | "cancel_reason">
>;

/** One row of the mapping: the ledger's type, when the event's fields say so. */
interface Rule {
  when?: Conditions;
  type: SubscriberEventType;
}

/**
 * **The mapping**, RevenueCat's event type to the ledger's.
 * Each type's rules are read in order and the first that fits is taken;
 * the last of each has no condition. A type not here (`TEST`, `TRANSFER`,
 * …) is not kept, and is counted in the import's log line.
 *
 * A start that paid nothing is a trial, whatever its `period_type`: an
 * Apple offer code's free month arrives so.
 */
export const eventTypes: Record<string, readonly Rule[]> = {
  INITIAL_PURCHASE: [
    { when: { period_type: "TRIAL" }, type: "trial_started" },
    { when: { price: 0 }, type: "trial_started" },
    { type: "purchased" },
  ],
  NON_RENEWING_PURCHASE: [{ type: "purchased" }],
  RENEWAL: [{ when: { is_trial_conversion: true }, type: "trial_converted" }, { type: "renewed" }],
  CANCELLATION: [
    { when: { cancel_reason: "CUSTOMER_SUPPORT" }, type: "refunded" },
    { when: { period_type: "TRIAL" }, type: "trial_cancelled" },
    { type: "cancelled" },
  ],
  UNCANCELLATION: [{ type: "uncancelled" }],
  EXPIRATION: [{ type: "expired" }],
  BILLING_ISSUE: [{ type: "billing_issue" }],
  PRODUCT_CHANGE: [{ type: "product_changed" }],
};

/** Every ledger type the mapping writes: what the importer declares. */
export const keptTypes: readonly SubscriberEventType[] = [
  ...new Set(Object.values(eventTypes).flatMap((rules) => rules.map((rule) => rule.type))),
];

/**
 * The ledger's types that are a transaction. Their id is the store's
 * transaction (`txn:<id>`), so the webhook and the daily backfill, which
 * both see a payment, write it once; and they happened when it was
 * purchased. Every other event is RevenueCat's own (`evt:<id>`), and
 * happened when RevenueCat made it.
 */
export const transactionTypes: ReadonlySet<SubscriberEventType> = new Set([
  "trial_started",
  "trial_converted",
  "purchased",
  "renewed",
]);

/** The row id of one store transaction, whichever path saw it. */
export const transactionId = (id: string) => `txn:${id}`;

const fits = (event: LifecycleEvent, when: Conditions = {}) =>
  Object.entries(when).every(([field, value]) => event[field as keyof Conditions] === value);

const at = (ms: number) => new Date(ms);

/**
 * How a kept event is identified and dated: a transaction by the store's
 * id and when it was purchased (undefined when the event lacks either),
 * any other by RevenueCat's own id and when RevenueCat made it.
 */
const identities = {
  transaction: (event: LifecycleEvent) =>
    event.transaction_id && event.purchased_at_ms != null
      ? { eventId: transactionId(event.transaction_id), occurredAt: at(event.purchased_at_ms) }
      : undefined,
  event: (event: LifecycleEvent) => ({
    eventId: `evt:${event.id}`,
    occurredAt: at(event.event_timestamp_ms),
  }),
};

/**
 * What the store paid the app: `price × (1 − tax_percentage −
 * commission_percentage)`, exactly, half to even to the cent (RevenueCat's
 * "Event Types and Fields"). Null when the price or either share is
 * missing: never guessed.
 */
const proceedsOf = ({ price, tax_percentage, commission_percentage }: LifecycleEvent) =>
  price == null || tax_percentage == null || commission_percentage == null
    ? null
    : toDollars(toCents(times(price, minus(1, tax_percentage, commission_percentage))));

/** The creator's word, trimmed; none when blank. The ledger keeps it lower-cased. */
const campaignOf = (event: LifecycleEvent) =>
  event.subscriber_attributes?.$campaign?.value?.trim() || null;

/** One kept event's row: the fields the ledger keeps, and nothing about the person. */
const rowOf = (event: LifecycleEvent, type: SubscriberEventType): LedgerRow => {
  const identity = identities[transactionTypes.has(type) ? "transaction" : "event"](event);
  if (!identity) {
    throw new DeliveryRefused(
      `RevenueCat's ${event.type} event ${event.id} has no transaction_id or purchased_at_ms`,
    );
  }
  return {
    kind: "event",
    ...identity,
    subscriber: event.app_user_id,
    type,
    product: event.product_id ?? null,
    period: event.period_type ? periods[event.period_type] : null,
    price: event.price ?? null,
    proceeds: proceedsOf(event),
    country: event.country_code ?? null,
    store: event.store?.toLowerCase() ?? null,
    environment: environments[event.environment],
    expiresAt: event.expiration_at_ms == null ? null : at(event.expiration_at_ms),
    offer: event.offer_code ?? null,
    campaign: campaignOf(event),
  };
};

/**
 * One webhook delivery's body, read: the row its event becomes, or nothing
 * and its type counted as skipped. `DeliveryRefused` when it isn't a
 * RevenueCat event, or a kept one lacks what its row needs.
 */
export const receive = (body: unknown): Received => {
  const delivery = Delivery.safeParse(body);
  if (!delivery.success) throw new DeliveryRefused("not a RevenueCat webhook event");
  const { type } = delivery.data.event;
  const rules = eventTypes[type];
  if (!rules) return { rows: [], skipped: [type] };
  const event = LifecycleEvent.safeParse((body as { event: unknown }).event);
  if (!event.success) {
    throw new DeliveryRefused(
      `RevenueCat's ${type} event isn't what Piggy reads: ${z.prettifyError(event.error)}`,
    );
  }
  const rule = rules.find((r) => fits(event.data, r.when));
  if (!rule) throw new DeliveryRefused(`no rule fits RevenueCat's ${type}`);
  return { rows: [rowOf(event.data, rule.type)], skipped: [] };
};
