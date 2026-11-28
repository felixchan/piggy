import type { LedgerRow, SubscriberEventType } from "@piggy/core";
import { z } from "zod";
import { type Context, pages, urls } from "./api.ts";
import { transactionId } from "./events.ts";

/** A customer of the project: only its id, the app's anonymous id. Its attributes are never read. */
const Customer = z.object({ id: z.string().min(1) });

/** A customer's subscription: where it was bought, and in which environment. */
const Subscription = z.object({
  id: z.string().min(1),
  environment: z.enum(["production", "sandbox"]),
  store: z.string().min(1).nullish(),
  country: z.string().min(1).nullish(),
});

/** One store transaction of a subscription (the Subscription Transactions page, 2026-10-30). */
const Transaction = z.object({
  id: z.string().min(1),
  purchased_at: z.number(),
  product_store_identifier: z.string().min(1).nullish(),
  /** RevenueCat's split of what was paid, in US dollars: the gross, and the proceeds to the app. */
  revenue_in_usd: z.object({ gross: z.number(), proceeds: z.number().nullish() }).nullish(),
  expiration_date: z.number().nullish(),
});
type Transaction = z.output<typeof Transaction>;

/**
 * The only event types the backfill writes, and so all the daily import
 * sees: a trial, a cancellation, a refund, an expiry and the rest come by
 * the webhook alone (the README's table says why).
 */
export const backfilledTypes = [
  "purchased",
  "renewed",
] as const satisfies readonly SubscriberEventType[];

/**
 * What a transaction certainly is, by the paid ones before it in its
 * subscription: the first paid one a purchase, every later one a renewal.
 * One that paid nothing (a free trial, an offer: the fields don't say
 * which) is not kept.
 */
const paidType = (paidBefore: number): (typeof backfilledTypes)[number] =>
  paidBefore === 0 ? "purchased" : "renewed";

const paid = (transaction: Transaction) => (transaction.revenue_in_usd?.gross ?? 0) > 0;

/** What a walk saw, for the import's log line: counts only, never an id. */
export interface Walked {
  customers: number;
  subscriptions: number;
  transactions: number;
  kept: number;
  /** Transactions that paid nothing, so not certainly a purchase or a renewal. */
  unpaid: number;
}

/**
 * **The backfill:** every customer, each one's subscriptions, and each
 * subscription's transactions, oldest first. It derives only what is
 * certain: each paid transaction is a purchase or a renewal, under the
 * same id the webhook gives it (`txn:<id>`), so the two paths write it
 * once. Trials, cancellations, refunds and the rest come from the webhook
 * alone (the importer's README says why), and so do the offer and the
 * creator's word: no REST v2 object carries them. The proceeds are
 * RevenueCat's own (`revenue_in_usd.proceeds`).
 */
export async function* backfill(ctx: Context, walked: Walked): AsyncIterable<LedgerRow> {
  const { projectId } = ctx.settings;
  for await (const customer of pages(ctx, urls.customers(projectId), Customer)) {
    walked.customers += 1;
    const owned = pages(ctx, urls.subscriptions(projectId, customer.id), Subscription);
    for await (const subscription of owned) {
      walked.subscriptions += 1;
      let paidBefore = 0;
      const url = urls.transactions(projectId, subscription.id);
      const query = { sort: "purchased_at", direction: "asc" };
      for await (const transaction of pages(ctx, url, Transaction, query)) {
        walked.transactions += 1;
        if (!paid(transaction)) {
          walked.unpaid += 1;
          continue;
        }
        walked.kept += 1;
        yield {
          kind: "event",
          eventId: transactionId(transaction.id),
          subscriber: customer.id,
          type: paidType(paidBefore),
          product: transaction.product_store_identifier ?? null,
          price: transaction.revenue_in_usd?.gross ?? null,
          proceeds: transaction.revenue_in_usd?.proceeds ?? null,
          country: subscription.country ?? null,
          store: subscription.store?.toLowerCase() ?? null,
          environment: subscription.environment,
          occurredAt: new Date(transaction.purchased_at),
          expiresAt:
            transaction.expiration_date == null ? null : new Date(transaction.expiration_date),
        };
        paidBefore += 1;
      }
    }
  }
}
