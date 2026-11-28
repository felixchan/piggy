import { type Day, dayOf, type MetricKey } from "@piggy/core";
import { type Ratio, ratio } from "./ratio.ts";
import { type FactLike, total } from "./series.ts";
import {
  type Access,
  bySubscriber,
  type CountOptions,
  counted,
  type EventLike,
  effects,
} from "./timeline.ts";

/** The days the funnel covers, both included. Events are placed by their UTC day. */
export interface FunnelWindow {
  from: Day;
  until: Day;
}

/**
 * The funnel's steps, in order. A store step is a metric's total; a
 * subscriber step counts the subscribers whose first trial, or first
 * payment, fell in the window, or, while the ledger can't see those
 * events, its source's own count of them (`charted`).
 */
export const funnelSteps = [
  { key: "impressions", title: "Impressions", metric: "store.impressions" },
  { key: "page_views", title: "Product page views", metric: "store.page_views" },
  { key: "downloads", title: "Downloads", metric: "store.downloads" },
  { key: "trials", title: "Trials started", access: "trial", charted: "subs.trials_new" },
  { key: "paid", title: "Paid", access: "paid", charted: "subs.paid_new" },
] as const satisfies readonly ({ key: string; title: string } & (
  | { metric: MetricKey }
  | { access: Access; charted: MetricKey }
))[];
export type FunnelStepKey = (typeof funnelSteps)[number]["key"];

/** Every metric the funnel's steps may read. */
export const funnelMetrics: MetricKey[] = funnelSteps.map((step) =>
  "metric" in step ? step.metric : step.charted,
);

/**
 * How a number was made: a source's reported facts, the subscribers'
 * events, or a source's charted counts standing in for events the ledger
 * can't see.
 */
export type Basis = "facts" | "events" | "charts";

export interface FunnelStep {
  key: FunnelStepKey;
  title: string;
  /** Null when the source doesn't report it: unknown, never 0. */
  count: number | null;
  /** This step over the one before; null for the first, or beside an unknown. */
  fromPrevious: Ratio | null;
  basis: Basis;
}

export interface FunnelOptions extends CountOptions {
  /** Where the subscriber steps are read from: the events, by default, or the charts. */
  subscribers?: "events" | "charts";
}

const inWindow = (window: FunnelWindow) => (day: Day) => window.from <= day && day <= window.until;

/** How many subscribers' first event of an access fell in the window. */
const firstsIn = (events: readonly EventLike[], access: Access, window: FunnelWindow) => {
  const within = inWindow(window);
  let count = 0;
  for (const own of bySubscriber(events).values()) {
    const first = own
      .filter((e) => effects[e.type].opens === access)
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())[0];
    if (first && within(dayOf(first.occurredAt))) count += 1;
  }
  return count;
};

/**
 * Impressions → product page views → downloads → trials started → paid,
 * over a window, each with its rate from the step before. The subscriber
 * steps count the events, or read the charts when asked: whoever calls it
 * knows whether the ledger can see those events (`sightOf`).
 */
export const funnel = (
  facts: readonly FactLike[],
  events: readonly EventLike[],
  window: FunnelWindow,
  { subscribers = "events", ...options }: FunnelOptions = {},
): FunnelStep[] => {
  const within = inWindow(window);
  const windowFacts = facts.filter((fact) => within(fact.day));
  const kept = counted(events, options);
  const read = funnelSteps.map((step) =>
    "metric" in step
      ? { count: total(windowFacts, step.metric), basis: "facts" as const }
      : subscribers === "charts"
        ? { count: total(windowFacts, step.charted), basis: "charts" as const }
        : { count: firstsIn(kept, step.access, window), basis: "events" as const },
  );
  return funnelSteps.map((step, index) => {
    const { count, basis } = read[index] ?? { count: null, basis: "facts" };
    const previous = index === 0 ? null : (read[index - 1]?.count ?? null);
    return {
      key: step.key,
      title: step.title,
      count,
      fromPrevious: count === null || previous === null ? null : ratio(count, previous),
      basis,
    };
  });
};
