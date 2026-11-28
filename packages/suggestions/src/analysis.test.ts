import { describe, expect, it } from "vitest";
import {
  askEach,
  collect,
  compare,
  expandQueries,
  ownSuggestions,
  queriesFor,
  selfRank,
  shared,
} from "./analysis.ts";
import { SuggestionTerm } from "./schema.ts";

const asked = (query: string, ...terms: string[]) => ({
  query,
  suggestions: terms.map((term, index) => ({ position: index + 1, term })),
});

describe("expandQueries", () => {
  it("is the term, then the term with each letter: 27 queries", () => {
    const queries = expandQueries("uv");
    expect(queries).toHaveLength(27);
    expect(queries.slice(0, 3)).toEqual(["uv", "uv a", "uv b"]);
    expect(queries.at(-1)).toBe("uv z");
  });
});

describe("queriesFor", () => {
  it("is the term alone, or the 27 with expand", () => {
    expect(queriesFor("uv", false)).toEqual(["uv"]);
    expect(queriesFor("uv", true)).toEqual(expandQueries("uv"));
  });
});

describe("askEach", () => {
  it("asks one query at a time, in order, and positions each answer from 1", async () => {
    const order: string[] = [];
    let open = 0;
    const result = await askEach(["uv", "uv a"], async (query) => {
      open += 1;
      expect(open).toBe(1);
      order.push(query);
      await Promise.resolve();
      open -= 1;
      return query === "uv" ? ["uv index", "uv light"] : [];
    });
    expect(order).toEqual(["uv", "uv a"]);
    expect(result).toEqual([asked("uv", "uv index", "uv light"), asked("uv a")]);
  });
});

describe("SuggestionTerm", () => {
  it("trims and lower-cases, and refuses a blank", () => {
    expect(SuggestionTerm.parse("  UV Index ")).toBe("uv index");
    expect(SuggestionTerm.safeParse(" ").success).toBe(false);
  });
});

describe("collect", () => {
  it("ranks by how many queries surfaced each, then best position, worked by hand", () => {
    // uv:   1 uv index · 2 uv light · 3 uv
    // uv a: 1 uv app   · 2 uv index
    // uv b: 1 uv bulb  · 2 uv app   · 3 uv light
    // uv index: 2 queries, best 1.  uv light: 2, best 2.  uv app: 2, best 1.
    // uv: 1, best 3.  uv bulb: 1, best 1.
    // So: uv index (2, 1), uv app (2, 1; seen after uv index), uv light (2, 2),
    // uv bulb (1, 1), uv (1, 3).
    const output = {
      term: "uv",
      queries: [
        asked("uv", "uv index", "uv light", "uv"),
        asked("uv a", "uv app", "uv index"),
        asked("uv b", "uv bulb", "uv app", "uv light"),
      ],
    };
    expect(collect(output).map((c) => [c.rank, c.term, c.surfacedBy, c.bestPosition])).toEqual([
      [1, "uv index", 2, 1],
      [2, "uv app", 2, 1],
      [3, "uv light", 2, 2],
      [4, "uv bulb", 1, 1],
      [5, "uv", 1, 3],
    ]);
  });

  it("is the own suggestions in order when only the term was asked", () => {
    const output = { term: "uv", queries: [asked("uv", "uv index", "uv light")] };
    expect(collect(output).map((c) => c.term)).toEqual(["uv index", "uv light"]);
  });
});

describe("selfRank and ownSuggestions", () => {
  it("finds the term in its own query, not in the others", () => {
    const output = {
      term: "uv index",
      queries: [asked("uv index", "uv index widget", "uv index"), asked("uv index a", "uv index")],
    };
    expect(ownSuggestions(output).map((s) => s.term)).toEqual(["uv index widget", "uv index"]);
    expect(selfRank(output)).toBe(2);
  });

  it("is null when the term is not among its own suggestions", () => {
    expect(selfRank({ term: "uv", queries: [asked("uv", "uv index")] })).toBeNull();
    expect(selfRank({ term: "uv", queries: [asked("uv")] })).toBeNull();
  });
});

describe("compare", () => {
  it("gives each own suggestion's move, worked by hand", () => {
    // Before: a1 b2 c3.  Now: c1 a2 d3.  c up 2, a down 1, d new, b gone.
    const before = { term: "t", queries: [asked("t", "a", "b", "c")] };
    const now = { term: "t", queries: [asked("t", "c", "a", "d"), asked("t a", "b")] };
    expect(compare(before, now).map((m) => [m.key, m.move])).toEqual([
      ["c", { kind: "up", by: 2 }],
      ["a", { kind: "down", by: 1 }],
      ["d", { kind: "new" }],
      ["b", { kind: "gone" }],
    ]);
  });
});

describe("shared", () => {
  it("is what both runs surfaced, in the first run's collected order", () => {
    const web = {
      term: "uv index",
      queries: [asked("uv index", "uv index today", "uv index", "uv index now")],
    };
    const store = {
      term: "uv index",
      queries: [asked("uv index", "uv index widget", "uv index", "uv index now")],
    };
    expect(shared(web, store)).toEqual(["uv index", "uv index now"]);
    expect(shared(web, { term: "x", queries: [asked("x")] })).toEqual([]);
  });
});
