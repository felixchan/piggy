import { describe, expect, it } from "vitest";
import { check } from "./check.ts";

describe("the check against Apple's report", () => {
  it("gives the drift in basis points, and whether it is within the threshold either way", () => {
    // $1,005.00 against $1,000.00: 50 bps over, at a threshold of 50; a cent more is 50.1.
    expect(check(100_500, 100_000, 50)).toEqual({ driftBps: 50, within: true });
    expect(check(100_501, 100_000, 50)).toEqual({ driftBps: 50.1, within: false });
    expect(check(99_400, 100_000, 50)).toEqual({ driftBps: -60, within: false });
    expect(check(99_400, 100_000, 60)).toMatchObject({ within: true });
  });

  it("reads nothing against nothing as no drift, and anything against nothing as out of bounds", () => {
    expect(check(0, 0, 50)).toEqual({ driftBps: 0, within: true });
    expect(check(1, 0, 50)).toEqual({ driftBps: Number.POSITIVE_INFINITY, within: false });
  });
});
