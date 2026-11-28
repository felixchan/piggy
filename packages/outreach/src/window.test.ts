import { defaultProgram } from "@piggy/creators";
import { describe, expect, it } from "vitest";
import { capDayOf, dayCap, daysSinceFirst } from "./ramp.ts";
import { nextWindow, windowOpen, zoneOf } from "./window.ts";

const program = defaultProgram(["us", "au", "nz"]);
const window = program.outreachWindow;
const at = (iso: string) => new Date(iso);

describe("the recipient's zone", () => {
  it("is the country's row of the table, and the US's for any other", () => {
    expect(zoneOf("us")).toBe("America/Chicago");
    expect(zoneOf("au")).toBe("Australia/Sydney");
    expect(zoneOf("nz")).toBe("Pacific/Auckland");
    expect(zoneOf("gb")).toBe("America/Chicago");
  });
});

describe("the sending window, 9:00–17:00 on weekdays in the recipient's time", () => {
  it("is now while it is open, and opens later the same day before 9:00", () => {
    const wednesday = at("2026-10-28T15:00:00Z"); // 10:00 in Chicago
    expect(nextWindow(wednesday, zoneOf("us"), window)).toEqual(wednesday);
    expect(windowOpen(wednesday, zoneOf("us"), window)).toBe(true);
    // 7:00 in Chicago: 9:00 CDT is 14:00 UTC.
    expect(nextWindow(at("2026-10-28T12:00:00Z"), zoneOf("us"), window)).toEqual(
      at("2026-10-28T14:00:00Z"),
    );
  });

  it("in the US: Friday after 17:00 goes on Monday at 9:00, after the clocks went back", () => {
    // Friday 17:30 CDT (UTC−5); daylight saving ends Sunday 1 November.
    const friday = at("2026-10-30T22:30:00Z");
    expect(windowOpen(friday, zoneOf("us"), window)).toBe(false);
    // Monday 9:00 CST is UTC−6: 15:00 UTC.
    expect(nextWindow(friday, zoneOf("us"), window)).toEqual(at("2026-11-02T15:00:00Z"));
  });

  it("in Australia: Friday evening goes on Monday at 9:00, after the clocks went forward", () => {
    // Friday 2 October 18:00 AEST (UTC+10); daylight saving starts Sunday 4 October.
    const friday = at("2026-10-02T08:00:00Z");
    // Monday 5 October 9:00 AEDT is UTC+11: 22:00 UTC the day before.
    expect(nextWindow(friday, zoneOf("au"), window)).toEqual(at("2026-10-04T22:00:00Z"));
  });

  it("in New Zealand: Saturday goes on Monday at 9:00, after the clocks went forward", () => {
    // Saturday 26 September 10:00 NZST (UTC+12); daylight saving starts Sunday 27 September.
    const saturday = at("2026-09-25T22:00:00Z");
    expect(windowOpen(saturday, zoneOf("nz"), window)).toBe(false);
    // Monday 28 September 9:00 NZDT is UTC+13: 20:00 UTC the day before.
    expect(nextWindow(saturday, zoneOf("nz"), window)).toEqual(at("2026-09-27T20:00:00Z"));
  });

  it("is each recipient's own: one moment, open in one country and shut in another", () => {
    // Monday 2 November 16:00 UTC: 10:00 in Chicago, 3:00 in Sydney, 5:00 in Auckland.
    const moment = at("2026-11-02T16:00:00Z");
    expect(windowOpen(moment, zoneOf("us"), window)).toBe(true);
    expect(windowOpen(moment, zoneOf("au"), window)).toBe(false);
    expect(windowOpen(moment, zoneOf("nz"), window)).toBe(false);
  });

  it("keeps to the days and hours it is given", () => {
    const weekend = { days: ["sat" as const], from: 10, until: 12 };
    // Friday 17:30 in Chicago, then Saturday 10:00 CDT.
    expect(nextWindow(at("2026-10-30T22:30:00Z"), zoneOf("us"), weekend)).toEqual(
      at("2026-10-31T15:00:00Z"),
    );
  });
});

describe("the ramp", () => {
  const cap = (days: number) => dayCap(program.outreachRamp, program.outreachDailyCap, days);

  it("is 5 on days 0 and 6, 10 on day 7, 30 on day 28 and day 90", () => {
    expect([0, 6, 7, 28, 90].map(cap)).toEqual([5, 5, 10, 30, 30]);
  });

  it("is held under the program's day cap", () => {
    expect(dayCap(program.outreachRamp, 12, 90)).toBe(12);
    expect(dayCap(program.outreachRamp, 12, 0)).toBe(5);
  });

  it("counts whole days from the first send, and day 0 before any", () => {
    expect(daysSinceFirst(null, at("2026-10-30T12:00:00Z"))).toBe(0);
    expect(daysSinceFirst(at("2026-10-23T12:00:00Z"), at("2026-10-30T11:59:00Z"))).toBe(6);
    expect(daysSinceFirst(at("2026-10-23T12:00:00Z"), at("2026-10-30T12:00:00Z"))).toBe(7);
  });

  it("counts a day's sends by the UTC day they go", () => {
    expect(capDayOf(at("2026-10-30T22:30:00Z"))).toEqual({
      from: at("2026-10-30T00:00:00Z"),
      until: at("2026-10-31T00:00:00Z"),
    });
  });
});
