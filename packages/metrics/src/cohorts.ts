import { addMonths, type Day, dayOf } from "@piggy/core";
import { type Ratio, ratio } from "./ratio.ts";
import { periodOf } from "./series.ts";
import {
  bySubscriber,
  type CountOptions,
  convertedAt,
  counted,
  type EventLike,
  effects,
  paidDuring,
  periodsOf,
  revenueOf,
} from "./timeline.ts";

export const cohortGrains = ["day", "week", "month"] as const;
export type CohortGrain = (typeof cohortGrains)[number];

/** The event that makes a subscriber a member of a cohort: their first of its kind. */
export const cohortAnchors = {
  trial_started: (event: EventLike) => event.type === "trial_started",
  first_paid: (event: EventLike) => effects[event.type].opens === "paid",
} as const;
export type CohortAnchor = keyof typeof cohortAnchors;
export const cohortAnchorKeys = Object.keys(cohortAnchors) as [CohortAnchor, ...CohortAnchor[]];

/** A moment some periods after another: days, weeks of seven days, or calendar months. */
const after: Record<CohortGrain, (moment: Date, periods: number) => Date> = {
  day: (moment, periods) => new Date(moment.getTime() + periods * 86_400_000),
  week: (moment, periods) => new Date(moment.getTime() + periods * 7 * 86_400_000),
  month: addMonths,
};

export interface CohortPeriod {
  /** 0 is the period that begins at each member's own first event. */
  period: number;
  /** Of the members who have lived the whole period, the share paid at some time in it. */
  subscribed: Ratio;
  /** Their revenue to the period's end, per member: realized lifetime value. */
  revenuePerMember: Ratio;
}

export interface Cohort {
  /** The day, or the first day of the week (Monday) or month, the members' first events fall in. */
  cohort: Day;
  size: number;
  /** Of the members who started a trial, the share who paid after it (`convertedAt`). */
  conversion: Ratio;
  periods: CohortPeriod[];
}

export interface CohortOptions extends CountOptions {
  grain: CohortGrain;
  from: CohortAnchor;
  /** What is known so far; by default, the latest event. */
  asOf?: Date;
}

interface Member {
  anchor: Date;
  events: EventLike[];
}

const latest = (events: readonly EventLike[]) =>
  new Date(events.reduce((last, e) => Math.max(last, e.occurredAt.getTime()), 0));

const periodsOfCohort = (members: readonly Member[], grain: CohortGrain, asOf: Date) => {
  const out: CohortPeriod[] = [];
  for (let period = 0; ; period += 1) {
    const lived = members
      .map((m) => ({
        ...m,
        start: after[grain](m.anchor, period),
        end: after[grain](m.anchor, period + 1),
      }))
      .filter((m) => m.end <= asOf);
    if (lived.length === 0) return out;
    const subscribed = lived.filter((m) => paidDuring(periodsOf(m.events), m.start, m.end));
    const revenue = revenueOf(lived.flatMap((m) => m.events.filter((e) => e.occurredAt < m.end)));
    out.push({
      period,
      subscribed: ratio(subscribed.length, lived.length),
      revenuePerMember: ratio(revenue, lived.length),
    });
  }
};

/**
 * Subscribers grouped by the day, week or month of their first trial, or of
 * their first payment. For each cohort: its size, its trial-to-paid
 * conversion, and for each period lived so far, the share still subscribed
 * and the revenue per member to date. Production events only, unless
 * sandbox is asked for.
 */
export const cohorts = (events: readonly EventLike[], options: CohortOptions): Cohort[] => {
  const kept = counted(events, options);
  if (kept.length === 0) return [];
  const asOf = options.asOf ?? latest(kept);
  const anchored = cohortAnchors[options.from];
  const byCohort = new Map<Day, Member[]>();
  for (const own of bySubscriber(kept.filter((e) => e.occurredAt <= asOf)).values()) {
    const first = own
      .filter(anchored)
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())[0];
    if (!first) continue;
    const key = periodOf[options.grain](dayOf(first.occurredAt));
    const members = byCohort.get(key) ?? [];
    members.push({ anchor: first.occurredAt, events: own });
    byCohort.set(key, members);
  }
  return [...byCohort.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([cohort, members]) => {
      const trialled = members.filter((m) => m.events.some((e) => e.type === "trial_started"));
      const converted = trialled.filter((m) => convertedAt(m.events) !== undefined);
      return {
        cohort,
        size: members.length,
        conversion: ratio(converted.length, trialled.length),
        periods: periodsOfCohort(members, options.grain, asOf),
      };
    });
};
