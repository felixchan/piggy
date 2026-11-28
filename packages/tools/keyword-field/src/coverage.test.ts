import { describe, expect, it } from "vitest";
import { coverage } from "./coverage.ts";

const listing = {
  title: "Tidewise: UV Index",
  subtitle: "Know when to wear sunscreen",
  keywords: "widget,timers",
};

describe("coverage", () => {
  it("combines words across the title, the subtitle and the field", () => {
    expect(coverage(listing, ["uv index widget", "sunscreen timer"])).toEqual([
      { term: "uv index widget", covered: true, missing: [] },
      { term: "sunscreen timer", covered: true, missing: [] },
    ]);
  });

  it("names every missing word, in the term's order", () => {
    expect(coverage(listing, ["uv index free", "sunburn spf forecast"])).toEqual([
      { term: "uv index free", covered: false, missing: ["free"] },
      { term: "sunburn spf forecast", covered: false, missing: ["sunburn", "spf", "forecast"] },
    ]);
  });

  it("matches a plural to its singular, both ways", () => {
    expect(coverage(listing, ["widgets", "timer"]).map((c) => c.covered)).toEqual([true, true]);
  });

  it("never counts a word that is never worth the room as missing", () => {
    expect(coverage(listing, ["the uv index app for sunscreen"])).toEqual([
      { term: "the uv index app for sunscreen", covered: true, missing: [] },
    ]);
  });

  it("reads a field written by hand, spaces and all", () => {
    expect(
      coverage({ title: "", subtitle: "", keywords: "uv index, Sunburn" }, ["sunburn uv"]),
    ).toEqual([{ term: "sunburn uv", covered: true, missing: [] }]);
  });
});
