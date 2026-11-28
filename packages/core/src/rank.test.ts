import { describe, expect, it } from "vitest";
import { rankMoves } from "./rank.ts";

const ranked = (...keys: string[]) => keys.map((key, index) => ({ key, rank: index + 1 }));

describe("rankMoves", () => {
  it("gives each entry's move, worked by hand", () => {
    // Before: A1 B2 C3 D4.  Now: C1 A2 E3 B4.
    // C: 3 to 1, up 2.  A: 1 to 2, down 1.  E: new.  B: 2 to 4, down 2.  D: gone.
    expect(
      rankMoves(ranked("A", "B", "C", "D"), ranked("C", "A", "E", "B")).map((m) => [
        m.key,
        m.rank,
        m.previousRank,
        m.move,
      ]),
    ).toEqual([
      ["C", 1, 3, { kind: "up", by: 2 }],
      ["A", 2, 1, { kind: "down", by: 1 }],
      ["E", 3, null, { kind: "new" }],
      ["B", 4, 2, { kind: "down", by: 2 }],
      ["D", null, 4, { kind: "gone" }],
    ]);
  });

  it("says same when nothing moved", () => {
    const list = ranked("A", "B");
    expect(rankMoves(list, list).map((m) => m.move)).toEqual([
      { kind: "same", by: 0 },
      { kind: "same", by: 0 },
    ]);
  });
});
