import {
  type Day,
  type Hemisphere,
  hemisphereOf,
  type StorefrontCode,
  storefrontZone,
} from "@piggy/core";
import { Seasons } from "astronomy-engine";

/** Where the sky's instants come from: arithmetic, by a maintained library. */
export const SKY_SOURCE = "https://github.com/cosinekitty/astronomy";

export type Season = "spring" | "summer" | "autumn" | "winter";

/**
 * The sky's four turns of the year, each with the season it begins in each
 * hemisphere: December's solstice begins summer in the south and winter in
 * the north. `key` is the library's name for the instant.
 */
export const skyEvents = [
  { key: "mar_equinox", name: "March equinox", begins: { north: "spring", south: "autumn" } },
  { key: "jun_solstice", name: "June solstice", begins: { north: "summer", south: "winter" } },
  { key: "sep_equinox", name: "September equinox", begins: { north: "autumn", south: "spring" } },
  { key: "dec_solstice", name: "December solstice", begins: { north: "winter", south: "summer" } },
] as const satisfies readonly {
  key: "mar_equinox" | "jun_solstice" | "sep_equinox" | "dec_solstice";
  name: string;
  begins: Record<Hemisphere, Season>;
}[];
export type SkyEvent = (typeof skyEvents)[number];

/** Each of a year's four instants, in UTC. */
export const skyInstants = (year: number): { event: SkyEvent; at: Date }[] => {
  const seasons = Seasons(year);
  return skyEvents.map((event) => ({ event, at: seasons[event.key].date }));
};

/** The date an instant falls on in a time zone. */
export const dayIn = (instant: Date, zone: string): Day => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
};

/** "December solstice: summer begins", as the country's hemisphere has it. */
export const skyName = (event: SkyEvent, hemisphere: Hemisphere): string =>
  `${event.name}: ${event.begins[hemisphere]} begins`;

/** A year's four turns as a country sees them: on its own date, named for its own seasons. */
export const skyDays = (country: StorefrontCode, year: number): { date: Day; name: string }[] =>
  skyInstants(year).map(({ event, at }) => ({
    date: dayIn(at, storefrontZone(country)),
    name: skyName(event, hemisphereOf(country)),
  }));
