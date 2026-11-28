/** Below this many in the denominator, a rate is marked too few to read. */
export const MIN_READABLE = 30;

/**
 * A rate, or an average per member, always with what it was made of: the
 * numerator and the denominator beside it, and whether there were too few
 * to read. Its value is null when there is nothing to divide by.
 */
export interface Ratio {
  numerator: number;
  denominator: number;
  value: number | null;
  tooFew: boolean;
}

export const ratio = (numerator: number, denominator: number): Ratio => ({
  numerator,
  denominator,
  value: denominator === 0 ? null : numerator / denominator,
  tooFew: denominator < MIN_READABLE,
});
