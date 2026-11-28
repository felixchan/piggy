import { describe, expect, it } from "vitest";
import { pack } from "./pack.ts";
import { KEYWORD_FIELD_LIMIT } from "./rules.ts";
import { KeywordFieldInput } from "./schema.ts";

const packed = (input: Partial<KeywordFieldInput> & Pick<KeywordFieldInput, "terms">) =>
  pack(KeywordFieldInput.parse({ title: "Sol", ...input }));

describe("pack", () => {
  it("packs Tidewise's listing lean, worked by hand", () => {
    // Title: tidewise uv index for aging. Subtitle: know when to wear sunscreen.
    // In, in turn: widget 6, reminder 15, timer 21, sun 25, skin 30, spf 34,
    // sunburn 42, tanning 50, forecast 59 (each after the first adds its comma).
    // Out: uv, index and aging (title), free (must not use), sunscreen (subtitle).
    const output = pack(
      KeywordFieldInput.parse({
        title: "Tidewise: UV Index for Aging",
        subtitle: "Know when to wear sunscreen",
        appName: "Tidewise",
        terms: [
          "uv index",
          "uv index widget",
          "uv index free",
          "sunscreen",
          "sunscreen reminder",
          "sunscreen timer",
          "uv",
          "sun",
          "skin",
          "spf",
          "sunburn",
          "tanning",
          "aging",
          "widget",
          "reminder",
          "timer",
          "forecast",
        ],
      }),
    );
    expect(output.field).toBe("widget,reminder,timer,sun,skin,spf,sunburn,tanning,forecast");
    expect(output.length).toBe(59);
    expect(output.excluded).toEqual([
      { word: "uv", reason: "title" },
      { word: "index", reason: "title" },
      { word: "free", reason: "must-not-use" },
      { word: "sunscreen", reason: "subtitle" },
      { word: "aging", reason: "title" },
    ]);
    expect(output.included[0]).toEqual({ word: "widget", serves: ["uv index widget", "widget"] });
    expect(output.coverage.filter((c) => !c.covered)).toEqual([
      { term: "uv index free", covered: false, missing: ["free"] },
    ]);
  });

  it("lists a word once: a plural after its singular is already listed, and serves both", () => {
    const output = packed({ terms: ["sunscreen reminder", "sunscreen reminders"] });
    expect(output.field).toBe("sunscreen,reminder");
    expect(output.excluded).toEqual([{ word: "reminders", reason: "listed" }]);
    expect(output.included[1]).toEqual({
      word: "reminder",
      serves: ["sunscreen reminder", "sunscreen reminders"],
    });
    expect(output.coverage.every((c) => c.covered)).toBe(true);
  });

  it("skips a word already in the title or subtitle, its plural too", () => {
    const output = packed({
      title: "UV Index Widgets",
      subtitle: "Timer",
      terms: ["uv index widget", "timers"],
    });
    expect(output.field).toBe("");
    expect(output.excluded.map((e) => [e.word, e.reason])).toEqual([
      ["uv", "title"],
      ["index", "title"],
      ["widget", "title"],
      ["timers", "subtitle"],
    ]);
  });

  it("leaves out the words never worth the room, the app's own name among them", () => {
    const output = packed({
      title: "Daily UV",
      appName: "Tidewise",
      terms: ["tidewise app for the skin"],
    });
    expect(output.field).toBe("skin");
    expect(output.excluded.map((e) => e.reason)).toEqual(Array(4).fill("never-worth"));
    // The name is not searched unless the title holds it, so the term still misses it.
    expect(output.coverage).toEqual([
      { term: "tidewise app for the skin", covered: false, missing: ["tidewise"] },
    ]);
  });

  it("never uses a word the listing must not, the run's own extras too", () => {
    const output = packed({ terms: ["uv free", "uvlens", "free uv"], exclude: ["UVLens"] });
    expect(output.field).toBe("uv");
    expect(output.excluded).toEqual([
      { word: "free", reason: "must-not-use" },
      { word: "uvlens", reason: "must-not-use" },
    ]);
  });

  it("passes over a word that does not fit and tries the next, to the last character", () => {
    // Nine ten-letter words: 90 + 8 commas = 98. A tenth needs 11 more and is passed
    // over; "x" needs 2 and fills the field to 100; "y" then has no room.
    const nine = [..."abcdefghi"].map((letter) => letter.repeat(10));
    const output = packed({ terms: [nine.join(" "), "jjjjjjjjjj", "x", "y"] });
    expect(output.field).toBe(`${nine.join(",")},x`);
    expect(output.length).toBe(KEYWORD_FIELD_LIMIT);
    expect(output.excluded).toEqual([
      { word: "jjjjjjjjjj", reason: "no-room" },
      { word: "y", reason: "no-room" },
    ]);
    expect(output.coverage.map((c) => c.covered)).toEqual([true, false, true, false]);
  });

  it("decides each word once and gives the same field every time", () => {
    const input = { terms: ["sun free", "free sun", "sun"] };
    expect(packed(input).excluded).toEqual([{ word: "free", reason: "must-not-use" }]);
    expect(packed(input)).toEqual(packed(input));
  });
});
