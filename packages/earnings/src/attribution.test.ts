import type { SubscriberEventType } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { attribute, attributionSources } from "./attribution.ts";
import type { EarningEvent } from "./events.ts";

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
  offer: null,
  campaign: null,
  ...more,
});

const creators = {
  campaign: new Map([
    ["luna", "luna"],
    ["maya", "maya"],
  ]),
};

describe("attribution", () => {
  it("reads the word the app recorded, on either platform, and nothing else", () => {
    expect(attributionSources.map((s) => s.source)).toEqual(["campaign"]);
  });

  it("gives a subscriber to the first word by time, and never changes it", () => {
    const found = attribute(
      [
        // Out of order on purpose: time decides, not the order given.
        event("e2", "s1", "2026-03-01T10:00:00Z", { type: "renewed", campaign: "maya" }),
        event("e1", "s1", "2026-02-01T10:00:00Z", { campaign: "luna", offer: "partners" }),
        event("e3", "s1", "2026-04-01T10:00:00Z", { type: "renewed", campaign: "maya" }),
      ],
      creators,
    );
    expect(found.get("s1")).toEqual({
      subscriber: "s1",
      creator: "luna",
      source: "campaign",
      eventId: "e1",
      at: new Date("2026-02-01T10:00:00Z"),
    });
  });

  it("names no creator by the program's offer alone: Apple's offer is everyone's", () => {
    const found = attribute(
      [event("offer", "s1", "2026-02-01T10:00:00Z", { offer: "partners" })],
      creators,
    );
    expect(found.has("s1")).toBe(false);
  });

  it("skips sandbox events, words no map names, and a source with no map", () => {
    const found = attribute(
      [
        event("sb", "s1", "2026-01-01T10:00:00Z", { environment: "sandbox", campaign: "maya" }),
        event("stranger", "s1", "2026-01-02T10:00:00Z", { campaign: "nobody" }),
        event("word", "s1", "2026-01-03T10:00:00Z", { campaign: "luna" }),
        event("none", "s2", "2026-01-01T10:00:00Z"),
      ],
      creators,
    );
    expect(found.get("s1")).toMatchObject({ creator: "luna", eventId: "word" });
    expect(found.has("s2")).toBe(false);
    const noMap = attribute(
      [event("word", "s1", "2026-01-03T10:00:00Z", { campaign: "luna" })],
      {},
    );
    expect(noMap.size).toBe(0);
  });
});
