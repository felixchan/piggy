import { describe, expect, it } from "vitest";
import type { Comparison } from "./api.ts";
import {
  filterLine,
  marksOf,
  overlapLine,
  points,
  pointsRange,
  reasonSentences,
  span,
} from "./changes.ts";

describe("the changes page's helpers", () => {
  it("writes a difference and its interval in percentage points", () => {
    expect(points(0.2)).toBe("+20.0 points");
    expect(points(-0.0286)).toBe("-2.9 points");
    expect(pointsRange({ low: -0.0677, high: 0.1243 })).toBe("-6.8 to +12.4 points");
    expect(span({ from: "2026-10-01", until: "2026-10-14" })).toBe("Oct 1 – Oct 14");
  });

  it("names the other changes inside the days, and what a result was read in", () => {
    expect(overlapLine([])).toBeNull();
    expect(
      overlapLine([
        { id: "c3", day: "2026-10-05", kind: "release", title: "Version 2.1", during: "before" },
        { id: "c2", day: "2026-10-16", kind: "price", title: "Annual $34.99", during: "settle" },
      ]),
    ).toBe("Also inside these days: Version 2.1 (Oct 5, before); Annual $34.99 (Oct 16, settle).");
    expect(filterLine(null)).toBeNull();
    expect(filterLine({ dim: "country", value: "AU" })).toBe("Only country Australia.");
    expect(filterLine({ dim: "campaign", value: "city-sydney" })).toBe(
      "Only campaign city-sydney.",
    );
  });

  it("says why a result can't tell yet", () => {
    const filling = { after: { days: 14, daysWithData: 9 } } as Comparison;
    expect(reasonSentences.filling(filling, 30)).toBe(
      "The after side has 9 days of its 14 so far.",
    );
    expect(reasonSentences["too few"](filling, 30)).toMatch(/fewer than 30/);
  });

  it("marks each period holding a change, every title on it, only where the chart has the period", () => {
    const changes = [
      { day: "2026-10-15", title: "New screenshots" },
      { day: "2026-10-13", title: "Version 2.1" },
      { day: "2026-08-01", title: "Before the chart" },
    ];
    const weeks = ["2026-10-05", "2026-10-12", "2026-10-19"];
    expect(marksOf(changes, "week", weeks)).toEqual([
      { period: "2026-10-12", titles: "Oct 13 · Version 2.1\nOct 15 · New screenshots" },
    ]);
    expect(marksOf(changes, "day", ["2026-10-15"])).toEqual([
      { period: "2026-10-15", titles: "Oct 15 · New screenshots" },
    ]);
  });
});
