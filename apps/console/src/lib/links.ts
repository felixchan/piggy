import { addDays, type DayRange, dayOf } from "@piggy/core";
import type { LinkPart } from "@piggy/links";

/** The ranges the Links page reads its counts over, in days, ending yesterday. */
export const linkRanges = ["7", "28", "90"] as const;
export type LinkRange = (typeof linkRanges)[number];

export const linkRangeOptions = linkRanges.map((days) => ({
  value: days,
  label: `Last ${days} days`,
}));

/**
 * The window of a range: the last `days` complete days, yesterday the last
 * (in UTC, the store's reporting zone), since today's counts aren't in yet.
 */
export const windowOf = (days: LinkRange, now = new Date()): DayRange => {
  const until = addDays(dayOf(now), -1);
  return { from: addDays(until, -(Number(days) - 1)), until };
};

/** Why a link's URL is not whole yet, a line for each part it lacks. */
export const missingLines: Record<LinkPart, string> = {
  appId:
    "The App Store id is missing from every link: set it in the project's context once the app exists.",
  providerToken:
    "The provider token (pt) is missing from every link: App Store Connect gives it with the first campaign link, once the app has analytics. Save it in the App Store Connect connection.",
};

/** What Apple's counting leaves out, said once beside the numbers. */
export const thresholdLine =
  "Apple shows each number only once it reaches 5 in the range: a dash means fewer, or none yet.";

/**
 * Where a campaign token stands on each page, so the Numbers page's
 * campaigns and the Links page's links point at each other by the token
 * alone, with no new query.
 */
export const tokenAnchor = {
  links: (token: string) => `link-${token}`,
  numbers: (token: string) => `campaign-${token}`,
} as const;
