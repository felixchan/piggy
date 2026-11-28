import { describe, expect, it } from "vitest";
import { characters, singularOf, wordsOf } from "./words.ts";

describe("wordsOf", () => {
  it("lower-cases, and parts words at spaces, commas and marks", () => {
    expect(wordsOf("Tidewise: UV Index for Aging")).toEqual([
      "tidewise",
      "uv",
      "index",
      "for",
      "aging",
    ]);
    expect(wordsOf("uv,index,sun-screen")).toEqual(["uv", "index", "sun", "screen"]);
  });

  it("keeps an apostrophe inside a word, and an ampersand as a word", () => {
    expect(wordsOf("Women’s sun & skin")).toEqual(["women's", "sun", "&", "skin"]);
  });
});

describe("singularOf", () => {
  it("reads a plural back to its singular, by the first ending that matches", () => {
    expect(
      ["reminders", "batteries", "glasses", "brushes", "watches", "boxes", "women's"].map(
        singularOf,
      ),
    ).toEqual(["reminder", "battery", "glass", "brush", "watch", "box", "women"]);
  });

  it("keeps a word that only looks plural, and every short word", () => {
    expect(
      ["glass", "status", "analysis", "sunscreen", "gps", "uvs", "spf"].map(singularOf),
    ).toEqual(["glass", "status", "analysis", "sunscreen", "gps", "uvs", "spf"]);
  });
});

describe("characters", () => {
  it("counts each character once, whatever its bytes", () => {
    expect(characters("uv,sun")).toBe(6);
    expect(characters("防晒,uv")).toBe(5);
  });
});
