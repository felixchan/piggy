import { describe, expect, it } from "vitest";
import { addMonthsUtc } from "./index.ts";
import { decimalOf, halfEven, minus, plus, times, toCents, toDollars } from "./money.ts";

describe("toCents", () => {
  it("rounds half to even on the decimal as written, not the double below it", () => {
    // 100.5 cents → 100 (even); 267.5 → 268 (even); −1.5 → −2 (even).
    expect(toCents(1.005)).toBe(100);
    expect(toCents(2.675)).toBe(268);
    expect(toCents(-0.015)).toBe(-2);
    // 101.5 → 102 (even), where the double, 101.49999999999999, would round to 101.
    expect(toCents(1.015)).toBe(102);
    expect(Math.round(1.015 * 100)).toBe(101);
  });

  it("keeps whole cents as they are, and gives them back as dollars", () => {
    expect(toCents(9.99)).toBe(999);
    expect(toCents(-59.99)).toBe(-5999);
    expect(toCents(0)).toBe(0);
    expect(toDollars(849)).toBe(8.49);
  });
});

describe("halfEven", () => {
  it("sends a half to the even neighbour, either side of zero", () => {
    expect([0.5, 1.5, 2.5, 3.5, -0.5, -1.5, -2.5].map((x) => halfEven(x))).toEqual([
      0, 2, 2, 4, 0, -2, -2,
    ]);
    expect([1.4999, 1.5001, -1.5001].map((x) => halfEven(x))).toEqual([1, 2, -2]);
  });

  it("divides exactly before it rounds", () => {
    // 1005 ÷ 10 = 100.5 → 100; 1015 ÷ 10 = 101.5 → 102; 849 × 5,000 ÷ 10,000 = 424.5 → 424.
    expect(halfEven(1005, 10)).toBe(100);
    expect(halfEven(1015, 10)).toBe(102);
    expect(halfEven(849 * 5000, 10_000)).toBe(424);
    expect(halfEven(-849 * 5000, 10_000)).toBe(-424);
    expect(halfEven(10, -4)).toBe(-2);
    expect(() => halfEven(1, 0)).toThrow(RangeError);
  });
});

describe("decimals", () => {
  it("read a number as written, its exponent included", () => {
    expect(decimalOf(2.675)).toEqual({ units: 2675n, scale: 3 });
    expect(decimalOf(-0.015)).toEqual({ units: -15n, scale: 3 });
    expect(decimalOf(1e-7)).toEqual({ units: 1n, scale: 7 });
    expect(decimalOf(1.5e21)).toEqual({ units: 1_500_000_000_000_000_000_000n, scale: 0 });
    expect(() => decimalOf(Number.NaN)).toThrow(RangeError);
  });

  it("add, subtract and multiply exactly, where doubles drift", () => {
    // 1 − 0.1 − 0.2 is 0.7000000000000001 in doubles.
    expect(halfEven(times(minus(1, 0.1, 0.2), 10))).toBe(7);
    expect(minus(1, 0.1, 0.2)).toEqual({ units: 7n, scale: 1 });
    expect(plus(0.1, 0.2)).toEqual({ units: 3n, scale: 1 });
    // 3.30 × (1 − 0.10 − 0.15) = 2.475 exactly → 248 cents (247.5 to even); the doubles say 247.
    expect(toCents(times(3.3, minus(1, 0.1, 0.15)))).toBe(248);
    expect(Math.round(3.3 * (1 - 0.1 - 0.15) * 100)).toBe(247);
  });
});

describe("addMonthsUtc", () => {
  const at = (iso: string) => new Date(iso);

  it("takes the 31st of January to the last day of February", () => {
    expect(addMonthsUtc(at("2026-01-31T10:00:00Z"), 1)).toEqual(at("2026-02-28T10:00:00Z"));
    expect(addMonthsUtc(at("2028-01-31T10:00:00Z"), 1)).toEqual(at("2028-02-29T10:00:00Z"));
    expect(addMonthsUtc(at("2026-01-31T10:00:00Z"), 12)).toEqual(at("2027-01-31T10:00:00Z"));
  });

  it("takes February 29 to the 29th of the next month, and a year on to February 28", () => {
    expect(addMonthsUtc(at("2028-02-29T23:30:00Z"), 1)).toEqual(at("2028-03-29T23:30:00Z"));
    expect(addMonthsUtc(at("2028-02-29T23:30:00Z"), 12)).toEqual(at("2029-02-28T23:30:00Z"));
  });
});
