import { describe, expect, it } from "vitest";
import { batch } from "./batch.ts";
import type { EarningsLine } from "./earnings.ts";

const line = (
  eventId: string,
  creator: string,
  amountCents: number,
  payable: string,
): EarningsLine => ({
  eventId,
  subscriber: `${creator}-subscriber`,
  creator,
  type: amountCents < 0 ? "refunded" : "renewed",
  proceedsCents: amountCents * 2,
  shareBps: 5000,
  amountCents,
  occurredAt: new Date(new Date(payable).getTime() - 45 * 86_400_000),
  payableAt: new Date(payable),
});

const asOf = new Date("2026-05-01T00:00:00Z");

const made = batch(
  [
    line("maya-1", "maya", 424, "2026-04-15T10:00:00Z"),
    // Payable at the very moment of the batch: taken.
    line("maya-2", "maya", 426, "2026-05-01T00:00:00.000Z"),
    // A millisecond later: left for the next batch.
    line("maya-3", "maya", 999, "2026-05-01T00:00:00.001Z"),
    line("luna-1", "luna", 300, "2026-04-20T00:00:00Z"),
    line("sol-1", "sol", 1000, "2026-04-20T00:00:00Z"),
    line("vega-1", "vega", 200, "2026-04-01T00:00:00Z"),
    line("vega-2", "vega", -500, "2026-04-02T00:00:00Z"),
  ],
  { asOf, minimumCents: 500, held: new Map([["sol", "a post is missing its disclosure"]]) },
);

describe("the batch", () => {
  it("pays each creator their payable lines on or before the batch, summed, at the minimum or over", () => {
    expect(
      made.payouts.map((p) => [p.creator, p.amountCents, p.lines.map((l) => l.eventId)]),
    ).toEqual([["maya", 850, ["maya-1", "maya-2"]]]);
  });

  it("carries a held creator with the reason, a balance under the minimum, and a negative one", () => {
    expect(made.carried.map((c) => [c.creator, c.amountCents, c.carries])).toEqual([
      ["luna", 300, { why: "under_minimum" }],
      ["sol", 1000, { why: "held", reason: "a post is missing its disclosure" }],
      ["vega", -300, { why: "negative" }],
    ]);
  });

  it("takes the minimum as an argument, and never pays a balance of nothing", () => {
    const low = batch([line("luna-1", "luna", 300, "2026-04-20T00:00:00Z")], {
      asOf,
      minimumCents: 300,
      held: new Map(),
    });
    expect(low.payouts.map((p) => p.amountCents)).toEqual([300]);
    const nothing = batch(
      [
        line("a", "luna", 300, "2026-04-20T00:00:00Z"),
        line("b", "luna", -300, "2026-04-21T00:00:00Z"),
      ],
      { asOf, minimumCents: 0, held: new Map() },
    );
    expect(nothing.payouts).toEqual([]);
    expect(nothing.carried[0]?.carries).toEqual({ why: "under_minimum" });
  });

  it("holds a held subscriber's lines apart, with the reason, and pays the creator's others", () => {
    const apart = batch(
      [
        line("maya-1", "maya", 600, "2026-04-15T10:00:00Z"),
        { ...line("maya-x", "maya", 424, "2026-04-16T10:00:00Z"), subscriber: "excess" },
      ],
      {
        asOf,
        minimumCents: 500,
        held: new Map(),
        heldSubscribers: new Map([["excess", "more than Apple counted"]]),
      },
    );
    expect(apart.payouts.map((p) => [p.creator, p.amountCents])).toEqual([["maya", 600]]);
    expect(apart.carried.map((c) => [c.creator, c.amountCents, c.carries])).toEqual([
      ["maya", 424, { why: "held", reason: "more than Apple counted" }],
    ]);
  });
});
