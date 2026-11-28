import { describe, expect, it } from "vitest";
import fixture from "../fixtures/search-uv-index-us.json" with { type: "json" };
import { compare, crowding } from "./analysis.ts";
import { SearchInput } from "./schema.ts";
import { appStoreSearch } from "./tool.ts";

const app = (appId: number, rank: number, ratingCount = 0) => ({
  appId,
  rank,
  ratingCount,
  name: `app ${appId}`,
});

describe("crowding", () => {
  it("agrees with the fixture's top ten, worked by hand", async () => {
    // Top ten rating counts: 14572 16304 1083 952 244 10956 1707 76 28 14.
    // At 1,000 or more: 14572 16304 1083 10956 1707, five apps.
    // Sorted: 14 28 76 244 952 | 1083 1707 10956 14572 16304; median (952 + 1083) / 2.
    const output = await appStoreSearch.run(
      SearchInput.parse({ term: "uv index", country: "us" }),
      {
        fetch: async () => new Response(JSON.stringify(fixture)),
        signal: new AbortController().signal,
        log: () => {},
      },
    );
    expect(crowding(output)).toEqual({
      top: 10,
      threshold: 1000,
      established: 5,
      medianRatingCount: 1017.5,
    });
  });

  it("reads fewer than ten when fewer came back, and nothing as no median", () => {
    expect(crowding({ apps: [app(1, 1, 5000), app(2, 2, 10), app(3, 3, 400)] })).toEqual({
      top: 3,
      threshold: 1000,
      established: 1,
      medianRatingCount: 400,
    });
    expect(crowding({ apps: [] }).medianRatingCount).toBeNull();
  });
});

describe("compare", () => {
  it("gives each app's move, worked by hand", () => {
    // Before: A1 B2 C3 D4.  Now: C1 A2 E3 B4.
    // C: 3 to 1, up 2.  A: 1 to 2, down 1.  E: new.  B: 2 to 4, down 2.  D: gone.
    const before = { apps: [app(1, 1), app(2, 2), app(3, 3), app(4, 4)] };
    const now = { apps: [app(3, 1), app(1, 2), app(5, 3), app(2, 4)] };
    expect(compare(before, now).map((m) => [m.appId, m.rank, m.previousRank, m.move])).toEqual([
      [3, 1, 3, { kind: "up", by: 2 }],
      [1, 2, 1, { kind: "down", by: 1 }],
      [5, 3, null, { kind: "new" }],
      [2, 4, 2, { kind: "down", by: 2 }],
      [4, null, 4, { kind: "gone" }],
    ]);
  });

  it("says same when nothing moved", () => {
    const run = { apps: [app(1, 1), app(2, 2)] };
    expect(compare(run, run).map((m) => m.move)).toEqual([
      { kind: "same", by: 0 },
      { kind: "same", by: 0 },
    ]);
  });
});
