import { addDays, type Day } from "@piggy/core";
import type { Span } from "./schema.ts";

/** The days of the week, in the order `Date.getUTCDay` counts them: Sunday is 0. */
export const weekdays = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;
export type Weekday = (typeof weekdays)[number];

/** A month of the year, 1 for January. */
export type Month = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

/** A rule that names one day of a year. */
export type DayRule =
  /** The same date every year: May 1. */
  | { kind: "date"; month: Month; day: number }
  /** The nth of a weekday in a month: the first Monday of May. */
  | { kind: "nth-weekday"; month: Month; weekday: Weekday; n: 1 | 2 | 3 | 4 | 5 }
  /** The last of a weekday before one of the country's public holidays, named as the library names it. */
  | { kind: "weekday-before"; weekday: Weekday; holiday: string };

/** When an awareness day, week or month falls, year by year. */
export type Rule =
  | DayRule
  /** A whole month. */
  | { kind: "month"; month: Month }
  /** Some days from a first one, both ends included: seven for most weeks. */
  | { kind: "week"; starts: DayRule; days: number };

/** One year's occurrence of a rule. */
export interface Occurrence {
  date: Day;
  /** The last day, for a week or a month. */
  until?: Day;
  span: Span;
}

/** One of the country's public holidays that year, by its name, if it has one. */
export type HolidayOn = (name: string) => Day | undefined;

const dayOfYear = (year: number, month: number, day: number): Day =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

const weekdayOf = (day: Day): number => new Date(`${day}T12:00:00Z`).getUTCDay();

const indexOf = (weekday: Weekday): number => weekdays.indexOf(weekday);

/** The day a day rule names in a year, or none: February 29 in a common year, a fifth Monday that isn't. */
const dayOf = (rule: DayRule, year: number, holidayOn: HolidayOn): Day | undefined => {
  switch (rule.kind) {
    case "date":
      return rule.day <= daysInMonth(year, rule.month)
        ? dayOfYear(year, rule.month, rule.day)
        : undefined;
    case "nth-weekday": {
      const first = dayOfYear(year, rule.month, 1);
      const day = 1 + ((indexOf(rule.weekday) - weekdayOf(first) + 7) % 7) + 7 * (rule.n - 1);
      return day <= daysInMonth(year, rule.month) ? dayOfYear(year, rule.month, day) : undefined;
    }
    case "weekday-before": {
      const holiday = holidayOn(rule.holiday);
      if (holiday === undefined) return undefined;
      const back = ((weekdayOf(holiday) - indexOf(rule.weekday) + 6) % 7) + 1;
      return addDays(holiday, -back);
    }
  }
};

/** A rule's occurrence in a year, or none. */
export const occurrenceOf = (
  rule: Rule,
  year: number,
  holidayOn: HolidayOn,
): Occurrence | undefined => {
  switch (rule.kind) {
    case "month":
      return {
        date: dayOfYear(year, rule.month, 1),
        until: dayOfYear(year, rule.month, daysInMonth(year, rule.month)),
        span: "month",
      };
    case "week": {
      const date = dayOf(rule.starts, year, holidayOn);
      return date === undefined
        ? undefined
        : { date, until: addDays(date, rule.days - 1), span: "week" };
    }
    default: {
      const date = dayOf(rule, year, holidayOn);
      return date === undefined ? undefined : { date, span: "day" };
    }
  }
};
