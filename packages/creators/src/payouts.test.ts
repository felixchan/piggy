import { dayIn } from "@piggy/core";
import { describe, expect, it } from "vitest";
import {
  batchNoteRefusal,
  type PayoutBatchPayload,
  payoutBatchSummary,
  payoutKey,
  periodOf,
} from "./payouts.ts";

const check = (verdict: PayoutBatchPayload["check"]["verdict"]): PayoutBatchPayload["check"] => ({
  verdict,
  paidCents: 100_000,
  owedCents: verdict === "over" ? 130_000 : 101_000,
  deposits: 3,
  driftBps: verdict === "over" ? 3000 : 100,
  thresholdBps: 1000,
  paidWindow: { from: "2026-08-01T14:00:00.000Z", until: "2026-10-30T14:00:00.000Z" },
  owedWindow: { from: "2026-06-27T14:00:00.000Z", until: "2026-09-25T14:00:00.000Z" },
});

const batch = (verdict: PayoutBatchPayload["check"]["verdict"]): PayoutBatchPayload => ({
  period: "2026-10",
  asOf: "2026-10-15T14:00:00.000Z",
  payouts: [
    {
      creatorId: "8a0c8d2e-5f43-4b8e-9d27-1d6c0b1f0a01",
      creatorName: "Maya",
      amountCents: 3400,
      paymentMethod: "ach",
      lineIds: ["8a0c8d2e-5f43-4b8e-9d27-1d6c0b1f0b01"],
    },
  ],
  carried: [],
  check: check(verdict),
});

describe("a payout", () => {
  it("is keyed at the provider by its own id", () => {
    expect(payoutKey("p-1")).toBe("payout:p-1");
  });

  it("belongs to the month it is made in, on the owner's clock", () => {
    // 03:00 UTC on November 1 is still October 31 in Chicago.
    expect(periodOf(new Date("2026-11-01T03:00:00Z"), "America/Chicago")).toBe("2026-10");
    expect(periodOf(new Date("2026-11-01T06:00:00Z"), "America/Chicago")).toBe("2026-11");
    expect(dayIn(new Date("2026-11-01T03:00:00Z"), "America/Chicago")).toBe("2026-10-31");
  });
});

describe("the batch", () => {
  it("says itself in one line", () => {
    expect(payoutBatchSummary(batch("within"), "USD")).toBe(
      "Payouts for 2026-10: $34.00 to 1 creator",
    );
  });

  it("needs the owner's note only when the check is over its threshold", () => {
    expect(batchNoteRefusal(batch("within"), "")).toBeNull();
    expect(batchNoteRefusal(batch("too_early"), "")).toBeNull();
    expect(batchNoteRefusal(batch("over"), "  ")).toMatch(/needs a note/);
    expect(batchNoteRefusal(batch("over"), "Apple paid September late")).toBeNull();
  });
});
