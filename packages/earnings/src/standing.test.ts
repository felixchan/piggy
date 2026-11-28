import { describe, expect, it } from "vitest";
import { heldBy, standing } from "./standing.ts";

const line = (amountCents: number, payable: string, payoutId: string | null = null) => ({
  proceedsCents: amountCents * 2,
  amountCents,
  payableAt: new Date(payable),
  payoutId,
});

const lines = [
  line(424, "2026-09-01T00:00:00Z", "payout-1"),
  line(426, "2026-10-01T00:00:00Z"),
  line(-424, "2026-10-30T12:00:00Z"),
  line(424, "2026-10-30T12:00:00.001Z"),
];
const asOf = new Date("2026-10-30T12:00:00Z");

describe("a creator's standing", () => {
  it("sums each line by where it stands: paid, past the hold, or still in it", () => {
    expect(standing(lines, { asOf, held: () => false })).toEqual({
      proceedsCents: 1700,
      earnedCents: 850,
      pendingCents: 424,
      payableCents: 2,
      heldCents: 0,
      paidCents: 424,
    });
  });

  it("holds what is payable while the creator has an open hold", () => {
    expect(standing(lines, { asOf, held: () => true })).toMatchObject({
      payableCents: 0,
      heldCents: 2,
    });
  });

  it("holds only the lines an open hold holds: a held subscriber's", () => {
    const held = new Set([lines[1]]);
    expect(standing(lines, { asOf, held: (line) => held.has(line) })).toMatchObject({
      payableCents: -424,
      heldCents: 426,
    });
  });

  it("is nothing without lines", () => {
    expect(standing([], { asOf, held: () => false }).earnedCents).toBe(0);
  });

  it("holds every line under a creator's hold, and only a subscriber's under theirs", () => {
    const creator = heldBy([{ reason: "no_tax_form", ref: "c1" }]);
    expect([creator({ attributionId: "a1" }), creator({ attributionId: "a2" })]).toEqual([
      true,
      true,
    ]);
    const subscriber = heldBy([{ reason: "apple_count", ref: "a1" }]);
    expect([subscriber({ attributionId: "a1" }), subscriber({ attributionId: "a2" })]).toEqual([
      true,
      false,
    ]);
  });
});
