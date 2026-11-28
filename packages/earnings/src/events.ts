import type { SubscriberEvent } from "@piggy/core";

/** What the earnings arithmetic reads of the ledger's events. */
export type EarningEvent = Pick<
  SubscriberEvent,
  | "eventId"
  | "subscriber"
  | "type"
  | "proceeds"
  | "environment"
  | "occurredAt"
  | "offer"
  | "campaign"
>;

/** The events a creator can be paid on: production only. A sandbox purchase never earns. */
export const production = <E extends EarningEvent>(events: readonly E[]): E[] =>
  events.filter((event) => event.environment === "production");

/** Oldest first; events at the same moment keep the order they came in. */
export const byTime = (a: { occurredAt: Date }, b: { occurredAt: Date }) =>
  a.occurredAt.getTime() - b.occurredAt.getTime();

/** Each subscriber's events, oldest first. */
export const bySubscriber = <E extends EarningEvent>(events: readonly E[]): Map<string, E[]> => {
  const subscribers = new Map<string, E[]>();
  for (const event of [...events].sort(byTime)) {
    const own = subscribers.get(event.subscriber) ?? [];
    own.push(event);
    subscribers.set(event.subscriber, own);
  }
  return subscribers;
};
