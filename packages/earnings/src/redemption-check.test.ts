import type { SubscriberEventType } from "@piggy/core";
import { describe, expect, it } from "vitest";
import type { EarningEvent } from "./events.ts";
import { redemptionCheck } from "./redemption-check.ts";

const event = (
  eventId: string,
  subscriber: string,
  iso: string,
  more: Partial<EarningEvent> = {},
): EarningEvent => ({
  eventId,
  subscriber,
  type: "trial_started" as SubscriberEventType,
  proceeds: 0,
  environment: "production",
  occurredAt: new Date(iso),
  offer: "partners",
  campaign: null,
  ...more,
});

const PT = "America/Los_Angeles";

const base = {
  offer: "partners",
  words: new Map([
    ["maya", "MAYA"],
    ["luna", "LUNA"],
  ]),
  from: "2026-10-01",
  until: "2026-10-28",
  zone: PT,
};

const attributions = [
  { id: "a1", subscriber: "s1", creator: "maya" },
  { id: "a2", subscriber: "s2", creator: "maya" },
  { id: "a3", subscriber: "s3", creator: "maya" },
  // Luna's Android subscriber carries no Apple offer: Apple has nothing to count.
  { id: "a4", subscriber: "s4", creator: "luna" },
];

const events = [
  event("e1", "s1", "2026-10-05T18:00:00Z", { campaign: "maya" }),
  event("e2", "s2", "2026-10-12T18:00:00Z", { campaign: "maya" }),
  event("e3", "s3", "2026-10-20T18:00:00Z", { campaign: "maya" }),
  event("e3b", "s3", "2026-11-20T18:00:00Z", { type: "renewed" }),
  event("e4", "s4", "2026-10-20T18:00:00Z", { campaign: "luna", offer: null }),
];

describe("the check against Apple's per-code counts", () => {
  it("passes a code Apple counted as often as Piggy", () => {
    const [maya, luna] = redemptionCheck({
      ...base,
      attributions,
      events,
      apple: [
        { code: "MAYA", day: "2026-10-05", redemptions: 1 },
        { code: "MAYA", day: "2026-10-12", redemptions: 2 },
        { code: "LUNA", day: "2026-10-12", redemptions: 0 },
      ],
    });
    expect(maya).toEqual({ creator: "maya", word: "MAYA", piggy: 3, apple: 3, excess: [] });
    expect(luna).toEqual({ creator: "luna", word: "LUNA", piggy: 0, apple: 0, excess: [] });
  });

  it("holds the subscribers past Apple's count, the latest to redeem", () => {
    const [maya] = redemptionCheck({
      ...base,
      attributions,
      events,
      apple: [{ code: "MAYA", day: "2026-10-05", redemptions: 1 }],
    });
    expect(maya).toMatchObject({ piggy: 3, apple: 1, excess: ["a2", "a3"] });
  });

  it("compares only the days given, each event on Apple's Pacific day", () => {
    const [maya] = redemptionCheck({
      ...base,
      attributions,
      // 03:00 UTC on Oct 29 is still Oct 28 in Los Angeles: inside.
      events: [event("late", "s1", "2026-10-29T03:00:00Z", { campaign: "maya" })],
      apple: [
        { code: "MAYA", day: "2026-10-28", redemptions: 1 },
        // A day past the compared ones counts for neither side.
        { code: "MAYA", day: "2026-10-29", redemptions: 5 },
      ],
    });
    expect(maya).toMatchObject({ piggy: 1, apple: 1, excess: [] });
  });

  it("never counts a sandbox redemption", () => {
    const [maya] = redemptionCheck({
      ...base,
      attributions,
      events: [event("sb", "s1", "2026-10-05T18:00:00Z", { environment: "sandbox" })],
      apple: [],
    });
    expect(maya).toMatchObject({ piggy: 0, excess: [] });
  });
});
