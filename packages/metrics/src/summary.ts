import {
  addMonths,
  type Day,
  dayOf,
  type LedgerSource,
  type MetricKey,
  type SubscriberEvent,
  type SubscriberEventType,
} from "@piggy/core";
import { type Cohort, type CohortAnchor, type CohortGrain, cohorts } from "./cohorts.ts";
import { type Definition, type DefinitionKey, definitions } from "./definitions.ts";
import {
  type Basis,
  type FunnelStep,
  type FunnelStepKey,
  type FunnelWindow,
  funnel,
  funnelMetrics,
} from "./funnel.ts";
import { MIN_READABLE, type Ratio, ratio } from "./ratio.ts";
import { type FactLike, periodOf, total } from "./series.ts";
import { sightOf } from "./sight.ts";
import { type LtvEstimate, ltvEstimate, subscriptions } from "./subscriptions.ts";
import type { CountOptions } from "./timeline.ts";

/**
 * The event types each derived number needs. Where the ledger can't see
 * them all from the moment the number reaches back to, the number reads
 * its source's charts instead, or says it waits for the webhook. Never 0.
 */
export const eventNeeds = {
  /** MRR and ARPU: the payments. */
  paid: ["purchased", "renewed"],
  /** Active subscriptions: the payments, and how paid periods end, a refund among them. */
  active: ["purchased", "renewed", "expired", "refunded"],
  /** The funnel's trials and paid, and the active trials. */
  trials: ["trial_started", "trial_converted"],
  /** Churn: the payments, and how paid periods end. */
  churn: ["purchased", "renewed", "expired", "refunded"],
  /** The cohorts: every step of a subscriber's life. */
  cohorts: ["trial_started", "trial_converted", "purchased", "renewed", "expired", "refunded"],
} as const satisfies Record<string, readonly SubscriberEventType[]>;

const between = (facts: readonly FactLike[], from: Day, until: Day) =>
  facts.filter((fact) => from <= fact.day && fact.day <= until);

/** The metrics a summary reads, over the window and the month before its end. */
export const summaryMetrics: MetricKey[] = [
  "store.impressions",
  "store.page_views",
  "store.downloads",
  "subs.active",
  "subs.trials_new",
  "subs.paid_new",
  "subs.active_trials",
  "subs.churn_actives",
  "subs.churn_expired",
  "store.campaign_page_views",
  "store.campaign_downloads",
];

/** One campaign over the window: its page views and first-time downloads, and the rate between. */
export interface CampaignRow {
  campaign: string;
  pageViews: number | null;
  downloads: number | null;
  downloadsPerView: Ratio | null;
}

/** The window's campaigns, by their tag, the most viewed first. */
export const campaigns = (facts: readonly FactLike[], window: FunnelWindow): CampaignRow[] => {
  const within = between(facts, window.from, window.until);
  const tags = [
    ...new Set(
      within.flatMap((fact) =>
        fact.metric === "store.campaign_page_views" || fact.metric === "store.campaign_downloads"
          ? [fact.dims.campaign ?? ""]
          : [],
      ),
    ),
  ].filter((tag) => tag !== "");
  return tags
    .map((campaign) => {
      const pageViews = total(within, "store.campaign_page_views", { campaign });
      const downloads = total(within, "store.campaign_downloads", { campaign });
      return {
        campaign,
        pageViews,
        downloads,
        downloadsPerView:
          pageViews === null || downloads === null ? null : ratio(downloads, pageViews),
      };
    })
    .sort((a, b) => (b.pageViews ?? 0) - (a.pageViews ?? 0));
};

/** A number, how it was made, the source it reads, and its definition's key. */
export interface Figure<V> {
  value: V;
  basis: Basis;
  /** The source it reads, by kind; null when no source declares it. */
  source: string | null;
  definition: DefinitionKey;
}

/** Each funnel step's definition by how it was made, and its rate's from the step before. */
const stepDefinitions: Record<
  FunnelStepKey,
  Partial<Record<Basis, DefinitionKey>> & { rate: DefinitionKey | null }
> = {
  impressions: { facts: "funnel.impressions", rate: null },
  page_views: { facts: "funnel.page_views", rate: "rate.page_views" },
  downloads: { facts: "funnel.downloads", rate: "rate.downloads" },
  trials: { events: "funnel.trials", charts: "funnel.trials.charts", rate: "rate.trials" },
  paid: { events: "funnel.paid", charts: "funnel.paid.charts", rate: "rate.paid" },
};

export type SummaryStep = FunnelStep & {
  source: string | null;
  definition: DefinitionKey | null;
  rateDefinition: DefinitionKey | null;
};

export interface SubscriptionsNow {
  asOf: Date;
  active: Figure<number | null>;
  activeTrials: Figure<number | null>;
  mrr: Figure<number | null>;
  /** Active subscribers whose period the source gave no price or end for: not in MRR or ARPU. */
  unpriced: number | null;
  churn: Figure<Ratio | null>;
  arpu: Figure<Ratio | null>;
  /** ARPU ÷ churn, always an estimate; made as its churn was. */
  ltvEstimate: Figure<LtvEstimate | null>;
}

export type CohortsNow = { grain: CohortGrain; from: CohortAnchor } & (
  | { held: true; cohorts: Cohort[] }
  /** The ledger can't see a subscriber's life yet: these sources' webhooks would deliver it. */
  | { held: false; waitsFor: { source: string; title: string }[] }
);

export interface Summary {
  window: FunnelWindow;
  asOf: Date;
  includeSandbox: boolean;
  funnel: SummaryStep[];
  subscriptions: SubscriptionsNow;
  cohorts: CohortsNow;
  campaigns: CampaignRow[];
  /** The source the campaigns come from; null when none declares them. */
  campaignsSource: string | null;
  /** Below this many in its denominator, a rate is marked too few to read. */
  minReadable: number;
  /** Every number's definition, by the key each number carries: the console holds no copy. */
  definitions: Record<DefinitionKey, Definition>;
}

export interface SummaryInput {
  /** The facts of `summaryMetrics`, from the month before `asOf` to the window's end. */
  facts: readonly FactLike[];
  /** Every event up to `asOf`. */
  events: readonly SubscriberEvent[];
  /** What each source declares, and whether it has imported. */
  sources: readonly LedgerSource[];
  window: FunnelWindow;
  asOf: Date;
  cohorts: { grain: CohortGrain; from: CohortAnchor };
  includeSandbox?: boolean;
}

/**
 * The charts' churn: of the subscriptions active on the month's first day,
 * the share that expired from then to `asOf`. Null without both counts.
 */
const chartedChurn = (facts: readonly FactLike[], monthAgo: Date, lastDay: Day): Ratio | null => {
  const first = dayOf(monthAgo);
  const active = total(between(facts, first, first), "subs.churn_actives");
  const expired = total(between(facts, first, lastDay), "subs.churn_expired");
  return active === null || expired === null ? null : ratio(expired, active);
};

/**
 * Everything the numbers page asks of one window: the funnel, where
 * subscriptions stand at its end, and the cohorts. Each derived number is
 * made from the events where the ledger holds every event it needs, and
 * otherwise from its source's charts, saying so; one that has neither is
 * unknown, never 0.
 */
export const summary = ({
  facts,
  events,
  sources,
  window,
  asOf,
  cohorts: cohortOptions,
  includeSandbox = false,
}: SummaryInput): Summary => {
  const sight = sightOf(sources, events);
  const options: CountOptions = { includeSandbox };
  const monthAgo = addMonths(asOf, -1);
  const lastDay = dayOf(new Date(asOf.getTime() - 1));
  const windowStart = new Date(`${window.from}T00:00:00Z`);
  const ofEvents = (types: readonly SubscriberEventType[]) =>
    sight.sourceOfEvents(types)?.source ?? null;
  const ofMetric = (metric: MetricKey) => sight.sourceOf(metric)?.source ?? null;

  const trialsSeen = sight.holds(eventNeeds.trials, windowStart);
  const steps = funnel(facts, events, window, {
    ...options,
    subscribers: trialsSeen ? "events" : "charts",
  }).map((step, index): SummaryStep => {
    const metric = funnelMetrics[index];
    const defined = stepDefinitions[step.key];
    return {
      ...step,
      source:
        step.basis === "events" || metric === undefined
          ? ofEvents(eventNeeds.trials)
          : ofMetric(metric),
      definition: defined[step.basis] ?? null,
      rateDefinition: defined.rate,
    };
  });

  const fromEvents = subscriptions(events, asOf, options);
  const paidSeen = sight.holds(eventNeeds.paid, monthAgo);
  const fromCharts = between(facts, dayOf(monthAgo), lastDay);
  const paid = <V>(value: V, definition: DefinitionKey): Figure<V | null> => ({
    value: paidSeen ? value : null,
    basis: "events",
    source: ofEvents(eventNeeds.paid),
    definition,
  });
  const active: Figure<number | null> = sight.holds(eventNeeds.active, monthAgo)
    ? {
        value: fromEvents.active,
        basis: "events",
        source: ofEvents(eventNeeds.active),
        definition: "subs.active",
      }
    : {
        value: total(between(facts, window.from, lastDay), "subs.active"),
        basis: "charts",
        source: ofMetric("subs.active"),
        definition: "subs.active.charts",
      };
  const activeTrials: Figure<number | null> = sight.holds(eventNeeds.trials, monthAgo)
    ? {
        value: fromEvents.activeTrials,
        basis: "events",
        source: ofEvents(eventNeeds.trials),
        definition: "subs.active_trials",
      }
    : {
        value: total(fromCharts, "subs.active_trials"),
        basis: "charts",
        source: ofMetric("subs.active_trials"),
        definition: "subs.active_trials.charts",
      };
  const churn: Figure<Ratio | null> = sight.holds(eventNeeds.churn, monthAgo)
    ? {
        value: fromEvents.churn,
        basis: "events",
        source: ofEvents(eventNeeds.churn),
        definition: "subs.churn",
      }
    : {
        value: chartedChurn(facts, monthAgo, lastDay),
        basis: "charts",
        source: ofMetric("subs.churn_expired"),
        definition: "subs.churn.charts",
      };
  const arpu = paid(fromEvents.arpu, "subs.arpu");
  const ltv =
    arpu.value === null || churn.value === null
      ? null
      : ltvEstimate({ arpu: arpu.value, churn: churn.value });

  const cohortsHeld = sight.heldFrom(eventNeeds.cohorts) !== null;
  return {
    window,
    asOf,
    includeSandbox,
    funnel: steps,
    subscriptions: {
      asOf,
      active,
      activeTrials,
      mrr: paid(fromEvents.mrr, "subs.mrr"),
      unpriced: paidSeen ? fromEvents.unpriced : null,
      churn,
      arpu,
      ltvEstimate: { value: ltv, basis: churn.basis, source: churn.source, definition: "subs.ltv" },
    },
    cohorts: cohortsHeld
      ? {
          ...cohortOptions,
          held: true,
          // The cohorts that began in the window.
          cohorts: cohorts(events, { ...cohortOptions, asOf, ...options }).filter(
            ({ cohort }) =>
              periodOf[cohortOptions.grain](window.from) <= cohort && cohort <= window.until,
          ),
        }
      : {
          ...cohortOptions,
          held: false,
          waitsFor: sight
            .webhooksFor(eventNeeds.cohorts)
            .map(({ source, title }) => ({ source, title })),
        },
    campaigns: campaigns(facts, window),
    campaignsSource: ofMetric("store.campaign_page_views"),
    minReadable: MIN_READABLE,
    definitions,
  };
};
