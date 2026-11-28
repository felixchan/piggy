import { addMonths } from "@piggy/core";
import { type Ratio, ratio } from "./ratio.ts";
import {
  bySubscriber,
  type CountOptions,
  counted,
  type EventLike,
  type Period,
  periodAt,
  periodsOf,
} from "./timeline.ts";

const DAY_MS = 86_400_000;

/**
 * The plans a paid period is read as, by its length: what share of a month
 * it pays for. A period is the plan nearest its length; an annual plan
 * counts as 1/12 a month.
 */
export const plans = [
  { plan: "week", days: 7, months: 12 / 52 },
  { plan: "month", days: 365.25 / 12, months: 1 },
  { plan: "two months", days: 365.25 / 6, months: 2 },
  { plan: "quarter", days: 365.25 / 4, months: 3 },
  { plan: "half year", days: 365.25 / 2, months: 6 },
  { plan: "year", days: 365.25, months: 12 },
] as const;

const nearestPlan = (days: number) =>
  plans.reduce((best, plan) =>
    Math.abs(Math.log(days / plan.days)) < Math.abs(Math.log(days / best.days)) ? plan : best,
  );

/**
 * What a paid period adds to MRR: its price spread over its plan's months.
 * Null when the source gave no price or no end, so it can't be priced.
 */
export const monthlyPrice = (period: Pick<Period, "opened">): number | null => {
  const { price, occurredAt, expiresAt } = period.opened;
  if (price === null || expiresAt === null) return null;
  const days = (expiresAt.getTime() - occurredAt.getTime()) / DAY_MS;
  return days > 0 ? price / nearestPlan(days).months : null;
};

export interface Subscriptions {
  asOf: Date;
  /** Subscribers in a paid period at `asOf`. */
  active: number;
  /** Subscribers in a trial at `asOf`. */
  activeTrials: number;
  /** Monthly recurring revenue at `asOf`, in US dollars, of the paid periods that can be priced. */
  mrr: number;
  /** Active subscribers whose period the source gave no price or end for: not in MRR or ARPU. */
  unpriced: number;
  /** Of the subscribers paid a month before `asOf`, the share no longer paid at `asOf`. */
  churn: Ratio;
  /** MRR per priced active subscriber: a month's revenue from each. */
  arpu: Ratio;
}

/**
 * Where subscriptions stand at a moment: active subscribers and trials,
 * MRR, the month's churn and ARPU. Production events only, unless sandbox
 * is asked for.
 */
export const subscriptions = (
  events: readonly EventLike[],
  asOf: Date,
  options: CountOptions = {},
): Subscriptions => {
  const monthAgo = addMonths(asOf, -1);
  let active = 0;
  let activeTrials = 0;
  let mrr = 0;
  let unpriced = 0;
  let paidMonthAgo = 0;
  let lost = 0;
  for (const own of bySubscriber(counted(events, options)).values()) {
    const periods = periodsOf(own.filter((e) => e.occurredAt <= asOf));
    const now = periodAt(periods, asOf);
    const then = periodAt(periods, monthAgo);
    if (now?.access === "trial") activeTrials += 1;
    if (now?.access === "paid") {
      active += 1;
      const monthly = monthlyPrice(now);
      if (monthly === null) unpriced += 1;
      else mrr += monthly;
    }
    if (then?.access === "paid") {
      paidMonthAgo += 1;
      if (now?.access !== "paid") lost += 1;
    }
  }
  return {
    asOf,
    active,
    activeTrials,
    mrr,
    unpriced,
    churn: ratio(lost, paidMonthAgo),
    arpu: ratio(mrr, active - unpriced),
  };
};

/** Lifetime value as ARPU ÷ churn: an estimate, and always labelled one. */
export interface LtvEstimate {
  kind: "estimate";
  /** Null when churn is unknown or zero. */
  value: number | null;
  arpu: Ratio;
  churn: Ratio;
  /** Whether either part had too few to read. */
  tooFew: boolean;
}

/**
 * ARPU ÷ churn. It assumes this month's churn holds forever, so it is an
 * estimate; the realized curve from `cohorts` is the number to trust.
 */
export const ltvEstimate = ({
  arpu,
  churn,
}: Pick<Subscriptions, "arpu" | "churn">): LtvEstimate => ({
  kind: "estimate",
  value:
    arpu.value === null || churn.value === null || churn.value === 0
      ? null
      : arpu.value / churn.value,
  arpu,
  churn,
  tooFew: arpu.tooFew || churn.tooFew,
});
