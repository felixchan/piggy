import { addMonths, type SubscriberEventType } from "@piggy/core";
import type { Attribution } from "./attribution.ts";
import { bySubscriber, type EarningEvent, production } from "./events.ts";
import { halfEven, toCents } from "./money.ts";

const DAY_MS = 86_400_000;

/** A share is in basis points: 10,000 is the whole. */
export const WHOLE_BPS = 10_000;

/**
 * **What earns, by event type.** A payment earns its proceeds and opens the
 * window at the subscriber's first; a refund earns its (negative) proceeds.
 * Each names its grace: how long past the window's end it may still fall,
 * since a refund comes after the payment it refunds. Each names what it
 * needs before it: a refund takes back a payment, so it earns only after a
 * paid line of the subscriber's on or after the attribution: one refunding a payment from before the attribution writes nothing.
 * Every other type (a trial among them) earns nothing.
 */
export const earningTypes = {
  trial_converted: { payment: true, grace: "none", needs: "nothing" },
  purchased: { payment: true, grace: "none", needs: "nothing" },
  renewed: { payment: true, grace: "none", needs: "nothing" },
  refunded: { payment: false, grace: "refund", needs: "paid_line" },
} as const satisfies Partial<
  Record<
    SubscriberEventType,
    { payment: boolean; grace: "none" | "refund"; needs: "nothing" | "paid_line" }
  >
>;
export type EarningType = keyof typeof earningTypes;
type Grace = (typeof earningTypes)[EarningType]["grace"];
type Needs = (typeof earningTypes)[EarningType]["needs"];

const earningOf = (type: SubscriberEventType) =>
  type in earningTypes ? earningTypes[type as EarningType] : undefined;

/** A creator's terms in force when a subscriber was attributed to them. */
export interface Terms {
  /** Their share of each line's proceeds, in basis points. */
  shareBps: number;
  /** How many calendar months from the subscriber's first payment earn. */
  windowMonths: number;
}

/** The terms in force for a creator at a moment, or nothing: then the subscriber earns nothing. */
export type TermsOf = (creator: string, attributedAt: Date) => Terms | undefined;

export interface EarningsOptions {
  /** Days after a line happens before it may be paid. */
  holdDays: number;
  /** Days past the window's end a refund still earns its negative: 60 unless said. */
  refundGraceDays?: number;
}

/** One event's earnings for its subscriber's creator. Money in whole cents. */
export interface EarningsLine {
  eventId: string;
  subscriber: string;
  creator: string;
  type: EarningType;
  proceedsCents: number;
  shareBps: number;
  /** The proceeds × the share ÷ 10,000, half to even. */
  amountCents: number;
  occurredAt: Date;
  /** `occurredAt` plus the hold. */
  payableAt: Date;
}

export interface Earnings {
  /** Oldest first. */
  lines: EarningsLine[];
  /** Events that would have earned but carry no proceeds: they earn nothing until they do. */
  unpriced: number;
}

const after = (moment: Date, days: number) => new Date(moment.getTime() + days * DAY_MS);

/**
 * **The earnings lines:** for each attributed subscriber whose creator has
 * terms, each production payment on or after the attribution and before the
 * window's end, and each refund before its end plus the grace. The window
 * runs from the subscriber's first payment on or after the attribution, for
 * the terms' months (calendar months, UTC); what came before the
 * attribution earns nothing. An event
 * with no proceeds earns nothing and is counted as `unpriced`.
 */
export const earnings = (
  events: readonly EarningEvent[],
  attribution: ReadonlyMap<string, Attribution>,
  terms: TermsOf,
  { holdDays, refundGraceDays = 60 }: EarningsOptions,
): Earnings => {
  const graceDays: Record<Grace, number> = { none: 0, refund: refundGraceDays };
  const lines: EarningsLine[] = [];
  let unpriced = 0;
  for (const [subscriber, all] of bySubscriber(production(events))) {
    const attributed = attribution.get(subscriber);
    const deal = attributed && terms(attributed.creator, attributed.at);
    if (!attributed || !deal) continue;
    // A creator brings a subscriber, not their past: only what
    // happens on or after the attribution earns, and the window opens there.
    const own = all.filter((event) => event.occurredAt >= attributed.at);
    const firstPayment = own.find((event) => earningOf(event.type)?.payment);
    if (!firstPayment) continue;
    const end = addMonths(firstPayment.occurredAt, deal.windowMonths);
    let paidLines = 0;
    const met: Record<Needs, () => boolean> = {
      nothing: () => true,
      paid_line: () => paidLines > 0,
    };
    for (const event of own) {
      const earning = earningOf(event.type);
      if (!earning || event.occurredAt >= after(end, graceDays[earning.grace])) continue;
      if (!met[earning.needs]()) continue;
      if (event.proceeds === null) {
        unpriced += 1;
        continue;
      }
      if (earning.payment) paidLines += 1;
      const proceedsCents = toCents(event.proceeds);
      lines.push({
        eventId: event.eventId,
        subscriber,
        creator: attributed.creator,
        type: event.type as EarningType,
        proceedsCents,
        shareBps: deal.shareBps,
        amountCents: halfEven(proceedsCents * deal.shareBps, WHOLE_BPS),
        occurredAt: event.occurredAt,
        payableAt: after(event.occurredAt, holdDays),
      });
    }
  }
  return { lines: lines.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime()), unpriced };
};
