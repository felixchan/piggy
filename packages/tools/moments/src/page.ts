import { addDays, type Day, type DayRange, daysBetween, type StorefrontCode } from "@piggy/core";
import type { Moment, MomentKind } from "./schema.ts";

/**
 * What a page of moments does with them once they are read: the window,
 * gathering, narrowing, and which posts are due. Pure and light: it reads
 * neither library, so the console bundles it without them.
 */

/** A post whose day to be ready is this close, or past, is due. */
export const DUE_WITHIN_DAYS = 7;

/** Some days from a first, both ends included. */
export const windowOf = (from: Day, days: number): DayRange => ({
  from,
  until: addDays(from, days - 1),
});

/** A moment is in a window when any of its days is: a month already under way still counts. */
export const overlaps = (moment: { date: Day; until?: Day }, window: DayRange): boolean =>
  moment.date <= window.until && (moment.until ?? moment.date) >= window.from;

/** By date, then name, then country. */
export const inOrder = (a: Moment, b: Moment): number =>
  a.date.localeCompare(b.date) ||
  a.name.localeCompare(b.name) ||
  a.country.localeCompare(b.country);

/** A moment shared by several countries, shown once: Christmas Day in three. */
export type Gathered = Omit<Moment, "country"> & { countries: StorefrontCode[] };

const occasionOf = (m: Omit<Moment, "country">) =>
  [m.kind, m.date, m.until ?? "", m.name].join("|");

/** Moments that are the same occasion on the same days, gathered with their countries, in order. */
export const gather = (moments: readonly Moment[]): Gathered[] => {
  const byOccasion = new Map<string, Gathered>();
  for (const { country, ...moment } of [...moments].sort(inOrder)) {
    const seen = byOccasion.get(occasionOf(moment));
    if (seen) seen.countries.push(country);
    else byOccasion.set(occasionOf(moment), { ...moment, countries: [country] });
  }
  return [...byOccasion.values()];
};

/** What a page of moments is narrowed to: one country, one kind; either left out, all. */
export interface MomentFilter {
  country?: StorefrontCode;
  kind?: MomentKind;
}

export const filterMoments = (
  moments: readonly Gathered[],
  { country, kind }: MomentFilter,
): Gathered[] =>
  moments.filter(
    (m) =>
      (country === undefined || m.countries.includes(country)) &&
      (kind === undefined || m.kind === kind),
  );

/** Whether a moment's post is due: its day to be ready within a week from today, or past. */
export const isDue = (moment: { postBy: Day }, today: Day): boolean =>
  daysBetween(today, moment.postBy) <= DUE_WITHIN_DAYS;
