import { z } from "zod";

/**
 * A calendar day, `YYYY-MM-DD`, with no zone of its own: a fact's day is in
 * its metric's reporting zone, which the metric registry names.
 */
export const Day = z.iso.date();
export type Day = string;

/** Some days, both included, in order: a window's `from` and `until`. */
export const DayRange = z.object({ from: Day, until: Day }).refine((r) => r.from <= r.until, {
  message: "from comes before until",
  path: ["until"],
});
export type DayRange = z.infer<typeof DayRange>;

const DAY_MS = 86_400_000;

const atNoon = (day: Day) => new Date(`${day}T12:00:00Z`);

/** The day a moment falls on, in UTC. */
export const dayOf = (moment: Date): Day => moment.toISOString().slice(0, 10);

/** The day a moment falls on in a time zone (`Europe/Paris`). */
export const dayIn = (moment: Date, timeZone: string): Day =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(moment);

export const addDays = (day: Day, days: number): Day =>
  dayOf(new Date(atNoon(day).getTime() + days * DAY_MS));

/** The days from one to the other, counting neither: `daysBetween(d, d) = 0`. */
export const daysBetween = (from: Day, until: Day): number =>
  Math.round((atNoon(until).getTime() - atNoon(from).getTime()) / DAY_MS);

/** Every day from one to the other, both included. */
export const eachDay = (from: Day, until: Day): Day[] =>
  Array.from({ length: Math.max(0, daysBetween(from, until) + 1) }, (_, i) => addDays(from, i));

/** The Monday of a day's week (ISO weeks start on Monday). */
export const weekOf = (day: Day): Day => addDays(day, -((atNoon(day).getUTCDay() + 6) % 7));

/** The first of a day's month. */
export const monthOf = (day: Day): Day => `${day.slice(0, 7)}-01`;

/**
 * A moment some calendar months later, in UTC: the same day of the month,
 * or the month's last day where it has fewer (January 31 → February 28).
 */
export const addMonths = (moment: Date, months: number): Date => {
  const next = new Date(moment);
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(moment.getUTCDate(), lastDay));
  return next;
};
