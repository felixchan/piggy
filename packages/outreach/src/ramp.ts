import type { OutreachRamp } from "@piggy/creators";

const DAY_MS = 86_400_000;

/** Whole days from a mailbox's first send to a moment; 0 before it has sent anything. */
export const daysSinceFirst = (firstSentAt: Date | null, at: Date): number =>
  firstSentAt === null
    ? 0
    : Math.max(0, Math.floor((at.getTime() - firstSentAt.getTime()) / DAY_MS));

/**
 * **A mailbox's cap on a day:** the ramp's step for the days since its
 * first send (the last step at or before them), held under the program's
 * own day cap.
 */
export const dayCap = (ramp: OutreachRamp, dailyCap: number, days: number): number => {
  const step = ramp.filter((row) => row.fromDay <= days).at(-1) ?? ramp[0];
  return Math.min(step?.cap ?? dailyCap, dailyCap);
};

/** The UTC day a moment falls in, as the caps count it: its start and its end. */
export const capDayOf = (moment: Date): { from: Date; until: Date } => {
  const from = new Date(
    Date.UTC(moment.getUTCFullYear(), moment.getUTCMonth(), moment.getUTCDate()),
  );
  return { from, until: new Date(from.getTime() + DAY_MS) };
};
