import type { SubscriberEvent, SubscriberEventType } from "@piggy/core";

/** What the arithmetic reads of a subscriber's event. */
export type EventLike = Pick<
  SubscriberEvent,
  "subscriber" | "type" | "price" | "environment" | "occurredAt" | "expiresAt"
>;

/** What a subscriber can be: in a trial, or paid for. */
export type Access = "trial" | "paid";

export interface Effect {
  opens?: Access;
  closes?: true;
  money?: true;
}

/**
 * What each event does to a subscriber's access, and whether money moved:
 * - `opens`: a period of access begins (and any earlier one ends there);
 * - `closes`: the current period ends now (it lapsed, or was refunded);
 * - `money`: its `price` is revenue (negative for a refund).
 *
 * A cancellation only turns renewal off: access runs to the period's end,
 * and its expiry closes it.
 */
export const effects: Record<SubscriberEventType, Effect> = {
  trial_started: { opens: "trial" },
  trial_converted: { opens: "paid", money: true },
  trial_cancelled: {},
  purchased: { opens: "paid", money: true },
  renewed: { opens: "paid", money: true },
  cancelled: {},
  uncancelled: {},
  expired: { closes: true },
  billing_issue: {},
  refunded: { closes: true, money: true },
  product_changed: {},
};

export interface CountOptions {
  /** Sandbox events are kept in the ledger but counted only when asked. */
  includeSandbox?: boolean;
}

/** The events the arithmetic counts: `production` only, unless sandbox is asked for. */
export const counted = <E extends EventLike>(
  events: readonly E[],
  { includeSandbox = false }: CountOptions = {},
): E[] => (includeSandbox ? [...events] : events.filter((e) => e.environment === "production"));

/** One period of access: from when, until when (null while the source hasn't said). */
export interface Period<E extends EventLike = EventLike> {
  access: Access;
  from: Date;
  until: Date | null;
  /** The event that opened it: its price and its plan. */
  opened: E;
}

const earlier = (a: Date | null, b: Date): Date => (a === null || b < a ? b : a);

const inTimeOrder = (a: EventLike, b: EventLike) => a.occurredAt.getTime() - b.occurredAt.getTime();

/** A subscriber's periods of access, in order, from their events. */
export const periodsOf = <E extends EventLike>(events: readonly E[]): Period<E>[] => {
  const periods: Period<E>[] = [];
  for (const event of [...events].sort(inTimeOrder)) {
    const effect = effects[event.type];
    const current = periods.at(-1);
    if (current && (effect.opens || effect.closes)) {
      current.until = earlier(current.until, event.occurredAt);
    }
    if (effect.opens) {
      periods.push({
        access: effect.opens,
        from: event.occurredAt,
        until: event.expiresAt,
        opened: event,
      });
    }
  }
  return periods;
};

/**
 * **When a subscriber's trial converted:** at their first payment after
 * their first trial began, whatever the source called it
 * (`trial_converted`, `purchased` or `renewed`). An offer code's free month
 * is followed by a plain renewal, with no conversion flag. Undefined when
 * they never started a trial, or never paid after it.
 */
export const convertedAt = (events: readonly EventLike[]): Date | undefined => {
  const ordered = [...events].sort(inTimeOrder);
  const trial = ordered.find((e) => effects[e.type].opens === "trial");
  if (!trial) return undefined;
  return ordered.find((e) => effects[e.type].opens === "paid" && e.occurredAt > trial.occurredAt)
    ?.occurredAt;
};

/** The period that holds a moment, if any. */
export const periodAt = <E extends EventLike>(
  periods: readonly Period<E>[],
  moment: Date,
): Period<E> | undefined =>
  periods.find((p) => p.from <= moment && (p.until === null || moment < p.until));

/** Whether any paid period overlaps `[from, until)`. */
export const paidDuring = (periods: readonly Period[], from: Date, until: Date): boolean =>
  periods.some(
    (p) => p.access === "paid" && p.from < until && (p.until === null || p.until > from),
  );

/** The revenue of some events: every payment, less every refund. */
export const revenueOf = (events: readonly EventLike[]): number =>
  events.reduce((total, e) => total + (effects[e.type].money ? (e.price ?? 0) : 0), 0);

/** Each subscriber's events, in the order they were first seen. */
export const bySubscriber = <E extends EventLike>(events: readonly E[]): Map<string, E[]> => {
  const subscribers = new Map<string, E[]>();
  for (const event of events) {
    const own = subscribers.get(event.subscriber) ?? [];
    own.push(event);
    subscribers.set(event.subscriber, own);
  }
  return subscribers;
};
