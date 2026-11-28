import { revenueCat } from "@piggy/connector-revenuecat";
import { defineImporter } from "@piggy/core";
import { backfill, backfilledTypes, type Walked } from "./backfill.ts";
import { chartMetrics, dailyFacts } from "./charts.ts";
import { keptTypes, receive } from "./events.ts";
import { recordings } from "./recordings.ts";

/**
 * RevenueCat's half of the ledger. Each day: the charts' facts over
 * the window, then the backfill of every customer's paid transactions.
 * As it happens, once Piggy has a public address: each webhook event,
 * through `receive`.
 */
export const revenueCatImporter = defineImporter(revenueCat, {
  title: "RevenueCat",
  metrics: chartMetrics,
  events: keptTypes,
  dailyEvents: backfilledTypes,
  /**
   * The backfill reads `revenue_in_usd`, the webhook's `price` is the USD
   * price, and the charts are asked for in `USD`.
   */
  currencies: ["USD"],
  async *run(window, ctx) {
    yield* dailyFacts(ctx, window);
    const walked: Walked = { customers: 0, subscriptions: 0, transactions: 0, kept: 0, unpaid: 0 };
    yield* backfill(ctx, walked);
    ctx.log("revenuecat backfill walked", { ...walked });
  },
  receive,
  recordings,
});
