/**
 * A decimal number, exactly: `units` ÷ 10^`scale`. Money is never left to
 * binary floating point: 2.675 is 2.675 here, not the double just below it.
 */
export interface Decimal {
  readonly units: bigint;
  readonly scale: number;
}

/** A number as the decimal it is written as: its shortest round-trip form (`String(value)`). */
export const decimalOf = (value: number | Decimal): Decimal => {
  if (typeof value !== "number") return value;
  if (!Number.isFinite(value)) throw new RangeError(`${value} isn't a finite number`);
  const [mantissa = "0", exponent = "0"] = String(value).toLowerCase().split("e");
  const [whole = "0", fraction = ""] = mantissa.split(".");
  const units = BigInt(`${whole}${fraction}`);
  const scale = fraction.length - Number(exponent);
  return scale >= 0 ? { units, scale } : { units: units * 10n ** BigInt(-scale), scale: 0 };
};

const atScale = (value: Decimal, scale: number): bigint =>
  value.units * 10n ** BigInt(scale - value.scale);

/** The sum of some decimals, exactly. */
export const plus = (...terms: readonly (number | Decimal)[]): Decimal => {
  const exact = terms.map(decimalOf);
  const scale = Math.max(0, ...exact.map((d) => d.scale));
  return { units: exact.reduce((sum, d) => sum + atScale(d, scale), 0n), scale };
};

/** The first less the rest, exactly. */
export const minus = (from: number | Decimal, ...less: readonly (number | Decimal)[]): Decimal => {
  const negated = less.map(decimalOf).map((d) => ({ units: -d.units, scale: d.scale }));
  return plus(from, ...negated);
};

/** The product of some decimals, exactly. */
export const times = (...factors: readonly (number | Decimal)[]): Decimal =>
  factors
    .map(decimalOf)
    .reduce((product, d) => ({ units: product.units * d.units, scale: product.scale + d.scale }), {
      units: 1n,
      scale: 0,
    });

/**
 * `numerator ÷ denominator`, rounded to a whole number half to even
 * (banker's rounding: 0.5 → 0, 1.5 → 2, 2.5 → 2, −1.5 → −2), exactly.
 */
export const halfEven = (
  numerator: number | Decimal,
  denominator: number | Decimal = 1,
): number => {
  const n = decimalOf(numerator);
  const d = decimalOf(denominator);
  if (d.units === 0n) throw new RangeError("halfEven: division by zero");
  const sign = d.units < 0n ? -1n : 1n;
  const top = sign * n.units * 10n ** BigInt(d.scale);
  const bottom = sign * d.units * 10n ** BigInt(n.scale);
  const truncated = top / bottom;
  const floor = top % bottom < 0n ? truncated - 1n : truncated;
  const twice = 2n * (top - floor * bottom);
  const up = twice > bottom || (twice === bottom && floor % 2n !== 0n);
  return Number(up ? floor + 1n : floor);
};

/** Dollars to whole cents, half to even, exactly: 1.005 → 100, 2.675 → 268, −0.015 → −2. */
export const toCents = (dollars: number | Decimal): number => halfEven(times(dollars, 100));

/** Whole cents back to dollars: the double nearest the two-place decimal. */
export const toDollars = (cents: number): number => cents / 100;
