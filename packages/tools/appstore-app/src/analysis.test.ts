import { describe, expect, it } from "vitest";
import { growth } from "./analysis.ts";

const listed = (
  ratingCount: number,
  rating: number | null,
  version: string,
  updatedAt: string,
) => ({
  app: { ratingCount, rating, version, updatedAt },
});

describe("growth", () => {
  it("gives the change between two runs, worked by hand", () => {
    // 230 ratings at 3.25 on 3.16.0 (Oct 1, 02:16), then 244 at 3.31 on 3.17.0 (Oct 27, 02:16).
    // Ratings: 244 - 230 = 14.  Rating: 3.31 - 3.25 = 0.06.  Days: Oct 1 to Oct 27 = 26.
    const result = growth(
      listed(230, 3.25, "3.16.0", "2026-10-01T02:16:38Z"),
      listed(244, 3.31, "3.17.0", "2026-10-27T02:16:38Z"),
    );
    expect(result).toMatchObject({
      ratingCount: 14,
      version: { from: "3.16.0", to: "3.17.0" },
      daysBetweenUpdates: 26,
    });
    expect(result?.rating).toBeCloseTo(0.06);
  });

  it("rounds the days between updates to whole days", () => {
    // Oct 1 02:16 to Oct 27 20:00 is 26 days and nearly 18 hours: 27 days.
    expect(
      growth(listed(1, 4, "1", "2026-10-01T02:16:38Z"), listed(1, 4, "2", "2026-10-27T20:00:00Z"))
        ?.daysBetweenUpdates,
    ).toBe(27);
  });

  it("says nothing shipped when the version is the same", () => {
    const run = listed(244, 3.31, "3.17.0", "2026-10-27T02:16:38Z");
    expect(growth(run, run)).toEqual({
      ratingCount: 0,
      rating: 0,
      version: null,
      daysBetweenUpdates: 0,
    });
  });

  it("has no change in rating when either run had none", () => {
    expect(
      growth(
        listed(0, null, "1", "2026-10-01T00:00:00Z"),
        listed(3, 4.7, "1", "2026-10-01T00:00:00Z"),
      )?.rating,
    ).toBeNull();
  });

  it("is null when either run did not find the app", () => {
    const found = listed(244, 3.31, "3.17.0", "2026-10-27T02:16:38Z");
    expect(growth({ app: null }, found)).toBeNull();
    expect(growth(found, { app: null })).toBeNull();
  });
});
