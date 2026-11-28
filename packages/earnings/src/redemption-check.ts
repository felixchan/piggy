import { type Day, dayIn } from "@piggy/core";
import { byTime, type EarningEvent, production } from "./events.ts";

/**
 * How many of the latest days read are left out of the check: Apple makes
 * a day's report "generally by 8 a.m. Pacific Time" the next day, so the
 * last day an import read may not have had its report yet. The day before
 * it was read again by that import, a day after its report was out.
 */
export const appleCountLagDays = 1;

/** One day's redemptions of one creator's code, as Apple's report counts them. */
export interface AppleRedemptions {
  /** The code, upper-case: the creator's word. */
  code: string;
  day: Day;
  redemptions: number;
}

/** A subscriber attributed to a creator, by the row's id. */
export interface CheckedAttribution {
  id: string;
  subscriber: string;
  creator: string;
}

export interface RedemptionCheckInput {
  attributions: readonly CheckedAttribution[];
  /** The project's events; only production ones are read. */
  events: readonly EarningEvent[];
  /** The program's offer's reference name: an event carrying it came through a creator's code at Apple. */
  offer: string;
  /** Each creator's word, by the creator. */
  words: ReadonlyMap<string, string>;
  apple: readonly AppleRedemptions[];
  /** The days compared, both included, in Apple's report's zone. */
  from: Day;
  until: Day;
  zone: string;
}

/** One creator's code, compared: Piggy's subscribers against Apple's redemptions, and the excess. */
export interface CodeComparison {
  creator: string;
  word: string;
  piggy: number;
  apple: number;
  /** The attributions past Apple's count, the latest to redeem first held: empty when Piggy counts no more. */
  excess: string[];
}

/**
 * **The check against Apple's per-code counts**: for each
 * creator with a word, the subscribers attributed to them by their word
 * whose first event carrying the program's offer falls in the days
 * compared (they redeemed at Apple then), against Apple's redemptions of
 * their code over the same days. Where Piggy counts more, the subscribers
 * past Apple's count, the latest to redeem, are the excess: no creator is
 * credited more subscribers than Apple counted.
 */
export const redemptionCheck = (input: RedemptionCheckInput): CodeComparison[] => {
  const inDays = (day: Day) => day >= input.from && day <= input.until;
  const redeemed = new Map<string, EarningEvent>();
  for (const event of production(input.events).sort(byTime)) {
    if (event.offer === input.offer && !redeemed.has(event.subscriber)) {
      redeemed.set(event.subscriber, event);
    }
  }
  return [...input.words].map(([creator, word]) => {
    const theirs = input.attributions
      .flatMap((row) => {
        const at = redeemed.get(row.subscriber);
        return row.creator === creator && at && inDays(dayIn(at.occurredAt, input.zone))
          ? [{ id: row.id, at }]
          : [];
      })
      .sort((a, b) => byTime(a.at, b.at) || a.at.eventId.localeCompare(b.at.eventId));
    const apple = input.apple
      .filter((row) => row.code === word && inDays(row.day))
      .reduce((sum, row) => sum + row.redemptions, 0);
    return {
      creator,
      word,
      piggy: theirs.length,
      apple,
      excess: theirs.slice(apple).map((row) => row.id),
    };
  });
};
