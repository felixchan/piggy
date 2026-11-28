import { type SendingWindow, type Weekday, weekdays } from "@piggy/creators";

/**
 * **The recipient's time, by their country:** a table, its first row the
 * fallback for a country it doesn't name. One zone per
 * country is a lean: most creators Piggy writes to live in its biggest
 * cities' zones.
 */
export const recipientZones = [
  { country: "us", zone: "America/Chicago" },
  { country: "au", zone: "Australia/Sydney" },
  { country: "nz", zone: "Pacific/Auckland" },
] as const;

/** A creator's zone, from their country; the first row's for any other. */
export const zoneOf = (country: string): string =>
  (recipientZones.find((row) => row.country === country) ?? recipientZones[0]).zone;

const HOUR_MS = 3_600_000;

/** A moment's wall-clock date and hour in a zone. */
const wallOf = (moment: Date, zone: string) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(moment);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
};

/** How far a zone's clock is ahead of UTC at a moment, in milliseconds. */
const offsetAt = (moment: Date, zone: string): number => {
  const wall = wallOf(moment, zone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return asUtc - Math.floor(moment.getTime() / 1000) * 1000;
};

/**
 * The moment a zone's clock reads `hour`:00 on a calendar day (given as a
 * UTC midnight). Asked twice, so a day whose offset changes (daylight
 * saving) still lands on the wall-clock hour.
 */
const atWallHour = (day: number, hour: number, zone: string): Date => {
  const wall = day + hour * HOUR_MS;
  const first = wall - offsetAt(new Date(wall), zone);
  return new Date(wall - offsetAt(new Date(first), zone));
};

const DAY_MS = 86_400_000;

/** A calendar day's weekday, Monday first. */
const weekdayOf = (day: number): Weekday => weekdays[(new Date(day).getUTCDay() + 6) % 7] ?? "mon";

/**
 * **When a message written now may go:** now, if the recipient's window is
 * open; otherwise the next time it opens, in their zone, on one of its days.
 */
export const nextWindow = (now: Date, zone: string, window: SendingWindow): Date => {
  const wall = wallOf(now, zone);
  const today = Date.UTC(wall.year, wall.month - 1, wall.day);
  for (let ahead = 0; ahead <= 7; ahead += 1) {
    const day = today + ahead * DAY_MS;
    if (!window.days.includes(weekdayOf(day))) continue;
    const opens = atWallHour(day, window.from, zone);
    const closes = atWallHour(day, window.until, zone);
    if (now < closes) return now < opens ? opens : now;
  }
  throw new Error("a window with at least one day opens within a week");
};

/** Whether the recipient's window is open at this moment. */
export const windowOpen = (now: Date, zone: string, window: SendingWindow): boolean =>
  nextWindow(now, zone, window).getTime() === now.getTime();
