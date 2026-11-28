import type { Day, StorefrontCode } from "@piggy/core";
import Holidays from "date-holidays";

/** Where the public holidays come from: a maintained library, read offline. */
export const HOLIDAYS_SOURCE = "https://github.com/commenthol/date-holidays";

export interface PublicHoliday {
  date: Day;
  /** In English, as the library names it. */
  name: string;
}

/** One reader per country, made once: the library parses its rules when made. */
const readers = new Map<StorefrontCode, Holidays>();

const readerOf = (country: StorefrontCode): Holidays => {
  const made =
    readers.get(country) ??
    // The whole country, no state or region; public holidays only, in English.
    new Holidays(country.toUpperCase(), { languages: ["en"], types: ["public"] });
  readers.set(country, made);
  return made;
};

/**
 * A country's public holidays in a year, in order. A substitute day off for
 * a holiday on a weekend is left out: the occasion is the holiday itself.
 */
export const publicHolidays = (country: StorefrontCode, year: number): PublicHoliday[] =>
  readerOf(country)
    .getHolidays(year, "en")
    .filter((holiday) => !holiday.substitute)
    .map((holiday) => ({ date: holiday.date.slice(0, 10), name: holiday.name }));

/** The lookup a rule such as "the Friday before Memorial Day" reads: a holiday's date by its name. */
export const holidayOn =
  (country: StorefrontCode, year: number) =>
  (name: string): Day | undefined =>
    publicHolidays(country, year).find((holiday) => holiday.name === name)?.date;
