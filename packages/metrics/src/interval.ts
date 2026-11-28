import type { Ratio } from "./ratio.ts";

/** The normal quantile of a two-sided 95% interval. */
export const Z_95 = 1.959963984540054;

/** An interval around an estimate, both ends included. */
export interface Interval {
  low: number;
  high: number;
}

/**
 * The Wilson score interval for one proportion, x of n, without continuity
 * correction (Wilson, E. B. (1927). "Probable inference, the law of
 * succession, and statistical inference." Journal of the American
 * Statistical Association 22(158): 209–212). Null when n is 0.
 */
export const wilson = ({ numerator: x, denominator: n }: Ratio, z = Z_95): Interval | null => {
  if (n === 0) return null;
  const p = x / n;
  const z2 = z * z;
  const scale = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / scale;
  const half = (z / scale) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
};

/**
 * The interval for the difference of two independent proportions, a − b,
 * by Newcombe's hybrid score method, built from each one's Wilson interval
 * (Newcombe, R. G. (1998). "Interval estimation for the difference between
 * independent proportions: comparison of eleven methods." Statistics in
 * Medicine 17(8): 873–890; method 10):
 *
 *   low  = (a − b) − √((a − l_a)² + (u_b − b)²)
 *   high = (a − b) + √((u_a − a)² + (b − l_b)²)
 *
 * Null when either side has nothing to divide by.
 */
export const newcombe = (a: Ratio, b: Ratio, z = Z_95): Interval | null => {
  const [wa, wb] = [wilson(a, z), wilson(b, z)];
  if (wa === null || wb === null || a.value === null || b.value === null) return null;
  const difference = a.value - b.value;
  return {
    low: difference - Math.hypot(a.value - wa.low, wb.high - b.value),
    high: difference + Math.hypot(wa.high - a.value, b.value - wb.low),
  };
};
