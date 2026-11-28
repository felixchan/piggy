import type { SubscriberEventType } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { attribute } from "./attribution.ts";
import { earnings, type Terms } from "./earnings.ts";
import type { EarningEvent } from "./events.ts";

const event = (
  eventId: string,
  subscriber: string,
  type: SubscriberEventType,
  iso: string,
  proceeds: number | null,
  more: Partial<EarningEvent> = {},
): EarningEvent => ({
  eventId,
  subscriber,
  type,
  proceeds,
  environment: "production",
  occurredAt: new Date(iso),
  offer: null,
  campaign: null,
  ...more,
});

const creators = {
  campaign: new Map([
    ["maya", "maya"],
    ["nova", "nova"],
    ["luna", "luna"],
  ]),
};

const deals: Record<string, Terms> = {
  maya: { shareBps: 5000, windowMonths: 12 },
  luna: { shareBps: 2500, windowMonths: 1 },
};

/**
 * Worked by hand. Maya's subscriber redeemed her free month on January 31
 * and first paid on February 28, a plain renewal: the window runs to
 * 2027-02-28T10:00Z, a refund's to 60 days later, 2027-04-29T10:00Z.
 * Luna's paid on January 17 for a month: the window ends February 17.
 */
const ledger: EarningEvent[] = [
  event("m-trial", "m", "trial_started", "2026-01-31T10:00:00Z", 0, {
    offer: "partners",
    campaign: "maya",
  }),
  event("m-1", "m", "renewed", "2026-02-28T10:00:00Z", 8.49),
  event("m-2", "m", "renewed", "2026-03-28T10:00:00Z", 8.51),
  event("m-sandbox", "m", "renewed", "2026-04-28T09:00:00Z", 8.49, { environment: "sandbox" }),
  event("m-unpriced", "m", "renewed", "2026-04-28T10:00:00Z", null),
  event("m-cancel", "m", "cancelled", "2026-05-01T10:00:00Z", null),
  event("m-last", "m", "renewed", "2027-02-28T09:59:59.999Z", 8.49),
  event("m-late", "m", "renewed", "2027-02-28T10:00:00.000Z", 8.49),
  event("m-refund-in", "m", "refunded", "2027-04-29T09:59:59.999Z", -8.49),
  event("m-refund-out", "m", "refunded", "2027-04-29T10:00:00.000Z", -8.49),
  event("l-trial", "l", "trial_started", "2026-01-10T00:00:00Z", 0, { campaign: "luna" }),
  event("l-conv", "l", "trial_converted", "2026-01-17T00:00:00Z", 4.24, { campaign: "luna" }),
  event("l-renew", "l", "renewed", "2026-02-17T00:00:00Z", 4.24, { campaign: "luna" }),
  event("n-1", "n", "purchased", "2026-01-05T00:00:00Z", 9, { campaign: "nova" }),
  event("x-1", "x", "purchased", "2026-01-05T00:00:00Z", 9.99),
];

const asked: [string, Date][] = [];
const terms = (creator: string, at: Date) => {
  asked.push([creator, at]);
  return deals[creator];
};

const made = earnings(ledger, attribute(ledger, creators), terms, { holdDays: 45 });
const amounts = (result = made) =>
  result.lines.map((l) => [l.eventId, l.proceedsCents, l.amountCents]);

describe("the earnings lines", () => {
  it("are each payment in the window and each refund in its grace, at the share, half to even", () => {
    expect(amounts()).toEqual([
      // 424 × 25% = 106.
      ["l-conv", 424, 106],
      // 849 × 50% = 424.5 → 424; 851 × 50% = 425.5 → 426.
      ["m-1", 849, 424],
      ["m-2", 851, 426],
      // One millisecond before the window's end earns; at the end, it doesn't.
      ["m-last", 849, 424],
      // A refund one millisecond inside the grace earns its negative: −424.5 → −424.
      ["m-refund-in", -849, -424],
    ]);
  });

  it("count the unpriced, and give sandbox, trials and every other type nothing", () => {
    expect(made.unpriced).toBe(1);
    const ids = made.lines.map((l) => l.eventId);
    for (const id of ["m-sandbox", "m-unpriced", "m-trial", "m-cancel", "l-trial", "l-renew"]) {
      expect(ids).not.toContain(id);
    }
  });

  it("ask the terms in force when each subscriber was attributed, and pay none without terms or a creator", () => {
    expect(asked).toEqual(
      expect.arrayContaining([
        ["maya", new Date("2026-01-31T10:00:00Z")],
        ["luna", new Date("2026-01-10T00:00:00Z")],
        ["nova", new Date("2026-01-05T00:00:00Z")],
      ]),
    );
    expect(made.lines.some((l) => l.subscriber === "n" || l.subscriber === "x")).toBe(false);
  });

  it("carry everything a payout needs, payable after the hold", () => {
    expect(made.lines[1]).toEqual({
      eventId: "m-1",
      subscriber: "m",
      creator: "maya",
      type: "renewed",
      proceedsCents: 849,
      shareBps: 5000,
      amountCents: 424,
      occurredAt: new Date("2026-02-28T10:00:00Z"),
      payableAt: new Date("2026-04-14T10:00:00Z"),
    });
  });

  it("take the refund's grace as an argument: with none, a refund past the window earns nothing", () => {
    const strict = earnings(ledger, attribute(ledger, creators), terms, {
      holdDays: 45,
      refundGraceDays: 0,
    });
    expect(strict.lines.map((l) => l.eventId)).not.toContain("m-refund-in");
  });
});

describe("a subscriber brought by a creator after they first paid", () => {
  /**
   * An existing subscriber who paid on March 1 and April 1, then typed
   * Luna's word on April 15: only the payments from then on earn, and the
   * one-month window opens at the first of them, May 1, so June 1's is out.
   */
  const late: EarningEvent[] = [
    event("p-1", "p", "purchased", "2026-03-01T00:00:00Z", 4.24),
    event("p-2", "p", "renewed", "2026-04-01T00:00:00Z", 4.24),
    event("p-word", "p", "cancelled", "2026-04-15T00:00:00Z", null, { campaign: "luna" }),
    event("p-3", "p", "renewed", "2026-05-01T00:00:00Z", 4.24, { campaign: "luna" }),
    event("p-4", "p", "renewed", "2026-05-31T23:59:59.999Z", 4.24, { campaign: "luna" }),
    event("p-5", "p", "renewed", "2026-06-01T00:00:00Z", 4.24, { campaign: "luna" }),
  ];
  const lines = earnings(late, attribute(late, creators), terms, { holdDays: 45 }).lines;

  it("earns nothing on the payments before the attribution", () => {
    expect(lines.map((l) => l.eventId)).not.toContain("p-1");
    expect(lines.map((l) => l.eventId)).not.toContain("p-2");
  });

  it("opens the window at the first payment on or after it", () => {
    expect(lines.map((l) => [l.eventId, l.amountCents])).toEqual([
      ["p-3", 106],
      ["p-4", 106],
    ]);
  });
});

describe("a refund of a payment from before the attribution", () => {
  /**
   * A subscriber paid on March 1, typed Luna's word on March 10, was
   * refunded March 1's payment on March 15, and paid again on April 1. The
   * refund comes before any paid line of theirs on or after the
   * attribution, so it takes back nothing Luna earned: it writes no line.
   * A refund after April 1's line still takes its line back.
   */
  const refundedEarly: EarningEvent[] = [
    event("q-1", "q", "purchased", "2026-03-01T00:00:00Z", 4.24),
    event("q-word", "q", "cancelled", "2026-03-10T00:00:00Z", null, { campaign: "luna" }),
    event("q-refund", "q", "refunded", "2026-03-15T00:00:00Z", -4.24, { campaign: "luna" }),
    event("q-2", "q", "renewed", "2026-04-01T00:00:00Z", 4.24, { campaign: "luna" }),
    event("q-refund-2", "q", "refunded", "2026-04-03T00:00:00Z", -4.24, { campaign: "luna" }),
  ];
  const lines = earnings(refundedEarly, attribute(refundedEarly, creators), terms, {
    holdDays: 45,
  }).lines;

  it("writes no line for a refund before any paid line on or after the attribution", () => {
    expect(lines.map((l) => [l.eventId, l.amountCents])).toEqual([
      ["q-2", 106],
      ["q-refund-2", -106],
    ]);
  });

  it("writes none for a subscriber whose only paid event came before the attribution", () => {
    const onlyBefore = refundedEarly.slice(0, 3);
    expect(
      earnings(onlyBefore, attribute(onlyBefore, creators), terms, { holdDays: 45 }).lines,
    ).toEqual([]);
  });
});
