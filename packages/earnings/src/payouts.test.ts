import { mercuryPayouts } from "@piggy/connector-mercury";
import type { StoreCheck } from "@piggy/creators";
import { describe, expect, it } from "vitest";
import { proposeBatch, type SentPayout, yearEndCard, yearTotals } from "./payouts.ts";

const provider = mercuryPayouts.declaration;
const zone = "America/Chicago";

const ids = {
  maya: "00000000-0000-4000-8000-00000000000a",
  luna: "00000000-0000-4000-8000-00000000000b",
  sol: "00000000-0000-4000-8000-00000000000c",
  vega: "00000000-0000-4000-8000-00000000000d",
};
const creators = new Map([
  [ids.maya, { name: "Maya", country: "us" }],
  [ids.luna, { name: "Luna", country: "au" }],
  [ids.sol, { name: "Sol", country: "us" }],
  [ids.vega, { name: "Vega", country: "nz" }],
]);

const check: StoreCheck = {
  verdict: "too_early",
  paidCents: 0,
  owedCents: 4000,
  deposits: 0,
  driftBps: null,
  thresholdBps: 1000,
  paidWindow: { from: "2026-07-17T14:00:00.000Z", until: "2026-10-15T14:00:00.000Z" },
  owedWindow: { from: "2026-06-12T14:00:00.000Z", until: "2026-09-10T14:00:00.000Z" },
};

let n = 0;
const line = (creator: string, amountCents: number, payable: string) => {
  n += 1;
  return {
    id: `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`,
    creator,
    subscriber: `${creator}-subscriber`,
    amountCents,
    payableAt: new Date(payable),
  };
};

const asOf = new Date("2026-10-15T14:00:00.000Z");

describe("the batch proposal", () => {
  const lines = [
    line(ids.maya, 1700, "2026-09-01T00:00:00Z"),
    line(ids.maya, 1700, "2026-10-15T14:00:00.000Z"),
    // Not yet payable: left for a later batch.
    line(ids.maya, 1700, "2026-10-15T14:00:00.001Z"),
    line(ids.luna, 3000, "2026-09-20T00:00:00Z"),
    line(ids.sol, 900, "2026-09-20T00:00:00Z"),
    line(ids.vega, 5000, "2026-09-20T00:00:00Z"),
  ];
  const made = proposeBatch({
    lines,
    held: new Map([[ids.vega, "No tax form on file with Mercury"]]),
    creators,
    asOf,
    minimumCents: 2500,
    check,
    provider,
    zone,
  });

  it("pays each creator their payable lines, with how they are paid and the lines it pays", () => {
    expect(made?.period).toBe("2026-10");
    expect(made?.asOf).toBe("2026-10-15T14:00:00.000Z");
    expect(made?.payouts).toEqual([
      {
        creatorId: ids.luna,
        creatorName: "Luna",
        amountCents: 3000,
        paymentMethod: "internationalWire",
        lineIds: [lines[3]?.id],
      },
      {
        creatorId: ids.maya,
        creatorName: "Maya",
        amountCents: 3400,
        paymentMethod: "ach",
        lineIds: [lines[0]?.id, lines[1]?.id],
      },
    ]);
  });

  it("carries the held creator with the hold's words, and one under the minimum", () => {
    expect(made?.carried).toEqual([
      {
        creatorId: ids.sol,
        creatorName: "Sol",
        amountCents: 900,
        lines: 1,
        why: "under_minimum",
        reason: null,
      },
      {
        creatorId: ids.vega,
        creatorName: "Vega",
        amountCents: 5000,
        lines: 1,
        why: "held",
        reason: "No tax form on file with Mercury",
      },
    ]);
    expect(made?.check).toBe(check);
  });

  it("proposes nothing in a month with nothing to pay", () => {
    expect(
      proposeBatch({
        lines: [line(ids.sol, 900, "2026-09-20T00:00:00Z")],
        held: new Map(),
        creators,
        asOf,
        minimumCents: 2500,
        check,
        provider,
        zone,
      }),
    ).toBeNull();
  });
});

const sent = (creatorId: string, amountCents: number, at: string | null): SentPayout => ({
  creatorId,
  amountCents,
  status: at === null ? "pending" : "sent",
  sentAt: at === null ? null : new Date(at),
});

const payouts = [
  sent(ids.maya, 150_000, "2026-03-16T15:00:00Z"),
  sent(ids.maya, 50_000, "2026-12-15T15:00:00Z"),
  // Sent at 03:00 UTC on New Year's Day: still 2026 in Chicago.
  sent(ids.sol, 199_999, "2027-01-01T03:00:00Z"),
  sent(ids.luna, 900_000, "2026-06-15T15:00:00Z"),
  sent(ids.vega, 300_000, "2025-12-15T15:00:00Z"),
  sent(ids.maya, 70_000, null),
];

describe("the year's totals", () => {
  it("sum what was sent in each calendar year, on the owner's clock", () => {
    expect(Object.fromEntries(yearTotals(payouts, 2026, zone))).toEqual({
      [ids.maya]: 200_000,
      [ids.sol]: 199_999,
      [ids.luna]: 900_000,
    });
  });
});

describe("the 1099 card", () => {
  it("lists in January the US creators at or over the threshold for the year before", () => {
    expect(
      yearEndCard(payouts, creators, {
        now: new Date("2027-01-10T15:00:00Z"),
        thresholdCents: 200_000,
        zone,
        provider,
      }),
    ).toEqual({
      year: 2026,
      creators: [{ creatorId: ids.maya, name: "Maya", totalCents: 200_000 }],
    });
  });

  it("shows nothing outside January", () => {
    expect(
      yearEndCard(payouts, creators, {
        now: new Date("2027-02-01T15:00:00Z"),
        thresholdCents: 200_000,
        zone,
        provider,
      }),
    ).toBeNull();
  });
});
