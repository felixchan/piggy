import { API_URL } from "@piggy/connector-revenuecat";
import type { Recording } from "@piggy/core";
import { urls } from "./api.ts";
import { type Chart, charts } from "./charts.ts";

/** The project the recordings answer for: the documentation's own example id. */
export const RECORDED_PROJECT = "proj1ab2c3d4";

/** The days the recorded charts cover, both included. */
export const RECORDED_WINDOW = { from: "2026-10-22", until: "2026-10-28" };

const fixture = async (loaded: Promise<{ default: unknown }>) => (await loaded).default;

/**
 * RevenueCat's replies, written by hand from its API v2 reference (no key
 * has been made yet): the eight charts and their options over
 * `RECORDED_WINDOW`, and three customers on two pages, each with one
 * subscription and its transactions. The customers carry an email and a
 * name in their attributes, which Piggy never reads.
 */
export const recordings = async (): Promise<Recording[]> => {
  const p = RECORDED_PROJECT;
  const options = await fixture(
    import("../fixtures/chart-options.json", { with: { type: "json" } }),
  );
  const chartReplies: Record<Chart, unknown> = {
    actives: await fixture(import("../fixtures/chart-actives.json", { with: { type: "json" } })),
    trials: await fixture(import("../fixtures/chart-trials.json", { with: { type: "json" } })),
    mrr: await fixture(import("../fixtures/chart-mrr.json", { with: { type: "json" } })),
    revenue: await fixture(import("../fixtures/chart-revenue.json", { with: { type: "json" } })),
    trials_new: await fixture(
      import("../fixtures/chart-trials-new.json", { with: { type: "json" } }),
    ),
    actives_new: await fixture(
      import("../fixtures/chart-actives-new.json", { with: { type: "json" } }),
    ),
    churn: await fixture(import("../fixtures/chart-churn.json", { with: { type: "json" } })),
    refund_rate: await fixture(
      import("../fixtures/chart-refund-rate.json", { with: { type: "json" } }),
    ),
  };
  const first = (await import("../fixtures/customers-1.json", { with: { type: "json" } })).default;
  const second = await fixture(import("../fixtures/customers-2.json", { with: { type: "json" } }));
  const owned = [
    (await import("../fixtures/subscriptions-a.json", { with: { type: "json" } })).default,
    (await import("../fixtures/subscriptions-b.json", { with: { type: "json" } })).default,
    (await import("../fixtures/subscriptions-c.json", { with: { type: "json" } })).default,
  ];
  const paid = [
    await fixture(import("../fixtures/transactions-a.json", { with: { type: "json" } })),
    await fixture(import("../fixtures/transactions-b.json", { with: { type: "json" } })),
    await fixture(import("../fixtures/transactions-c.json", { with: { type: "json" } })),
  ];
  return [
    ...(Object.keys(charts) as Chart[]).flatMap((chart) => [
      { url: urls.chartOptions(p, chart), body: options },
      { url: urls.chart(p, chart), body: chartReplies[chart] },
    ]),
    { url: urls.customers(p), body: first },
    { url: new URL(first.next_page, new URL(API_URL).origin).toString(), body: second },
    ...owned.flatMap((list, i) => {
      const subscription = list.items[0];
      if (!subscription) return [];
      return [
        { url: urls.subscriptions(p, subscription.customer_id), body: list },
        { url: urls.transactions(p, subscription.id), body: paid[i] },
      ];
    }),
  ];
};
