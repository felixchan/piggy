import type { SubscriberEventType } from "@piggy/core";
import { describe, expect, it } from "vitest";
import type { EarningEvent } from "./events.ts";
import { type Deposit, storeCheck } from "./store-check.ts";

const NOW = new Date("2026-10-30T14:00:00.000Z");
const DAY_MS = 86_400_000;
const daysAgo = (days: number, ms = 0) => new Date(NOW.getTime() - days * DAY_MS + ms);

const event = (
  id: string,
  type: SubscriberEventType,
  at: Date,
  proceeds: number | null,
  environment: EarningEvent["environment"] = "production",
): EarningEvent => ({
  eventId: id,
  subscriber: `s-${id}`,
  type,
  proceeds,
  environment,
  occurredAt: at,
  offer: null,
  campaign: null,
});

const deposit = (dollars: number, at: Date): Deposit => ({
  amountCents: Math.round(dollars * 100),
  postedAt: at,
});

/**
 * Worked by hand, lag 35 and the 90-day windows: the deposits' window is
 * the 90 days to now (Aug 1 14:00 to Oct 30 14:00), the ledger's the 90 days
 * ending 35 days ago (Jun 27 14:00 to Sep 25 14:00).
 */
const events: EarningEvent[] = [
  // In the ledger's window: $600 + $500 − $100 = $1,000.00 owed.
  event("in-1", "purchased", daysAgo(125), 600),
  event("in-2", "renewed", daysAgo(36), 500),
  event("in-refund", "refunded", daysAgo(50), -100),
  // Out of it, either side, or not a payment, or not production.
  event("too-old", "renewed", daysAgo(125, -1), 999),
  event("too-new", "renewed", daysAgo(35), 999),
  event("trial", "trial_started", daysAgo(60), 0),
  event("sandbox", "renewed", daysAgo(60), 999, "sandbox"),
  event("unpriced", "renewed", daysAgo(60), null),
];

const options = { now: NOW, lagDays: 35, thresholdBps: 1000 };

describe("the check of what the stores paid", () => {
  it("reads the deposits over the 90 days to now, and the ledger over the 90 ending the lag earlier", () => {
    const made = storeCheck(
      [
        deposit(600, daysAgo(60)),
        deposit(450, daysAgo(10)),
        // Outside the deposits' window: not counted.
        deposit(5000, daysAgo(90, -1)),
      ],
      events,
      options,
    );
    expect(made).toEqual({
      verdict: "within",
      paidCents: 105_000,
      owedCents: 100_000,
      deposits: 2,
      // (1,000 − 1,050) ÷ 1,050, in bps.
      driftBps: (-5_000 * 10_000) / 105_000,
      thresholdBps: 1000,
      paidWindow: { from: "2026-08-01T14:00:00.000Z", until: "2026-10-30T14:00:00.000Z" },
      owedWindow: { from: "2026-06-27T14:00:00.000Z", until: "2026-09-25T14:00:00.000Z" },
    });
  });

  it("is over its threshold when the ledger drifts more than it from the deposits, either way", () => {
    const over = storeCheck(
      [deposit(400, daysAgo(60)), deposit(400, daysAgo(10))],
      events,
      options,
    );
    // $1,000 owed against $800 paid: 2,500 bps.
    expect(over).toMatchObject({ verdict: "over", driftBps: 2500, paidCents: 80_000 });
    const under = storeCheck(
      [deposit(700, daysAgo(60)), deposit(700, daysAgo(10))],
      events,
      options,
    );
    expect(under).toMatchObject({ verdict: "over", paidCents: 140_000 });
    expect(under.driftBps).toBeCloseTo(-2857.14, 2);
  });

  it("is too early to tell with fewer than two store deposits, and asks for no note", () => {
    const one = storeCheck([deposit(10, daysAgo(10))], events, options);
    expect(one).toMatchObject({ verdict: "too_early", deposits: 1, driftBps: null });
    expect(storeCheck([], events, options)).toMatchObject({
      verdict: "too_early",
      deposits: 0,
      paidCents: 0,
      owedCents: 100_000,
    });
  });
});
