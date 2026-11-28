import type { BoardRow } from "@piggy/board";
import { describe, expect, it } from "vitest";
import { check } from "./check.ts";
import { diff } from "./diff.ts";
import { exportText } from "./export.ts";
import { ListingFields, lengthOf } from "./fields.ts";
import { Locale, regionOf } from "./listing.ts";
import { type Demand, score } from "./score.ts";

/** A seed's listing: its name, its subtitle and its keyword field. */
const seed = ListingFields.parse({
  name: "Tidewise: UV Index for Aging",
  subtitle: "Know when to wear sunscreen",
  keywords: "widget,reminder,timer,sun,skin,spf,sunburn,tanning,forecast",
});

const context = {
  competitors: [
    { name: "UVLens - UV Index" },
    { name: "UV Index Widget - Worldwide" },
    { name: "UV Index: SunWise" },
  ],
};

const run = { id: "r", at: "2026-10-30T07:00:00.000Z" };
const cell = <T>(value: T) => ({ kind: "run" as const, run, stale: false, value });
const notRun = { kind: "not run" as const };
const crowding = { top: 10, threshold: 1000, established: 5, medianRatingCount: 1017.5 };

/** A board row with only the two columns the score reads. */
const row = (term: string, store: number | null | undefined): BoardRow => ({
  term,
  country: "us",
  store: store === undefined ? notRun : cell(store),
  crowding: store === undefined ? notRun : cell(crowding),
  ranks: notRun,
  web: notRun,
  both: notRun,
});

const demand: Demand = {
  terms: ["uv index", "uv index free", "sunscreen timer", "uv lens", "tanning"],
  rows: [
    row("uv index", 2),
    row("uv index free", null),
    row("sunscreen timer", undefined),
    row("uv lens", 4),
    row("tanning", 1),
  ],
};

describe("check", () => {
  it("finds nothing wrong with Tidewise's seed", () => {
    expect(check(seed, context)).toEqual([]);
  });

  it("says a field is over its limit, in its unit", () => {
    const long = { ...seed, subtitle: "Know exactly when to wear sunscreen" };
    expect(check(long, context)).toEqual([
      { field: "subtitle", kind: "over", length: 35, max: 30, unit: "characters" },
    ]);
    // The keyword field counts bytes: 98 letters and an "é" are 99 characters but 100 bytes.
    const accent = { ...seed, keywords: `${"a".repeat(98)}é` };
    expect(lengthOf(accent, "keywords")).toBe(100);
    expect(check({ ...accent, keywords: `${accent.keywords}x` }, context)).toContainEqual({
      field: "keywords",
      kind: "over",
      length: 101,
      max: 100,
      unit: "bytes",
    });
  });

  it("says a name is under Apple's two characters", () => {
    expect(check({ ...seed, name: "A" }, context)).toEqual([
      { field: "name", kind: "under", length: 1, min: 2, unit: "characters" },
    ]);
  });

  it("finds a competitor's whole name in the description, and never its words alone", () => {
    const named = { ...seed, description: "Clearer than uvlens — uv index at a glance." };
    expect(check(named, context)).toEqual([
      { field: "description", kind: "competitor", name: "UVLens - UV Index" },
    ]);
    const plain = { ...seed, description: "The UV index, and a widget, worldwide." };
    expect(check(plain, context)).toEqual([]);
  });

  it("finds a must-not-use word, with why, and a caption is checked like any field", () => {
    const free = { ...seed, subtitle: "Free sunscreen timer" };
    expect(check(free, context)).toEqual([
      { field: "subtitle", kind: "must-not-use", word: "free", why: expect.any(String) },
    ]);
    const caption = { ...seed, screenshotCaptions: ["Your skin's day", "UV Index: SunWise"] };
    expect(check(caption, context)).toEqual([
      { field: "screenshotCaptions", kind: "competitor", name: "UV Index: SunWise" },
    ]);
  });

  it("keeps the keyword field's own rules: no space after a comma, no keyword under three", () => {
    const loose = { ...seed, keywords: "widget, reminder,uv" };
    expect(check(loose, context)).toEqual([
      { field: "keywords", kind: "space-after-comma" },
      { field: "keywords", kind: "short-keyword", keyword: "uv", min: 3 },
    ]);
  });

  it("refuses a caption of two lines", () => {
    expect(ListingFields.safeParse({ screenshotCaptions: ["one\ntwo"] }).success).toBe(false);
  });
});

describe("score", () => {
  it("covers a term across the name and the keywords, and names the one word missing", () => {
    const scored = score(seed, demand);
    const of = (term: string) => scored.terms.find((t) => t.term === term);
    // "uv" and "index" from the name, "tanning" from the keywords; "timer" from the keywords and "sunscreen" from the subtitle.
    expect(of("uv index")).toMatchObject({ covered: true, missing: [] });
    expect(of("sunscreen timer")).toMatchObject({ covered: true, demand: false });
    expect(of("uv index free")).toMatchObject({ covered: false, missing: ["free"], demand: false });
    expect(of("uv lens")).toMatchObject({ covered: false, missing: ["lens"], demand: true });
    expect(scored.covered).toBe(3);
  });

  it("puts uncovered terms with demand first, then the rest in the project's order", () => {
    expect(score(seed, demand).terms.map((t) => t.term)).toEqual([
      "uv lens",
      "uv index free",
      "uv index",
      "tanning",
      "sunscreen timer",
    ]);
  });

  it("sets the board's store suggestion and crowding beside each term, in each country", () => {
    const [first] = score(seed, demand).terms;
    expect(first?.places).toEqual([{ country: "us", store: cell(4), crowding: cell(crowding) }]);
  });
});

describe("diff", () => {
  it("compares field by field, with the words that came and went and the score's change", () => {
    const next = { ...seed, keywords: "widget,reminder,timer,sun,skin,spf,sunburn,lens,forecast" };
    const changed = diff(seed, next, demand);
    expect(changed.fields.filter((f) => f.changed).map((f) => f.field)).toEqual(["keywords"]);
    expect(changed.fields.find((f) => f.field === "keywords")).toMatchObject({
      added: ["lens"],
      removed: ["tanning"],
    });
    expect(changed.score).toEqual({
      before: 3,
      after: 3,
      of: 5,
      gained: ["uv lens"],
      lost: ["tanning"],
    });
  });

  it("finds nothing changed between a version and itself", () => {
    const same = diff(seed, seed, demand);
    expect(same.fields.some((f) => f.changed)).toBe(false);
    expect(same.score).toMatchObject({ gained: [], lost: [] });
  });
});

describe("exportText", () => {
  it("writes the fields under App Store Connect's names, in its order", () => {
    const text = exportText({ ...seed, screenshotCaptions: ["See the sun", "Know your skin"] });
    expect(text).toBe(
      `${[
        "Name\nTidewise: UV Index for Aging",
        "Subtitle\nKnow when to wear sunscreen",
        "Promotional Text\n",
        "Description\n",
        "Keywords\nwidget,reminder,timer,sun,skin,spf,sunburn,tanning,forecast",
        "What's New in This Version\n",
        "Screenshot captions\nSee the sun\nKnow your skin",
      ].join("\n\n")}\n`,
    );
  });
});

describe("a listing's locale", () => {
  it("takes App Store Connect's codes and refuses others", () => {
    for (const code of ["en-US", "en-GB", "ja", "zh-Hans", "pt-BR"]) {
      expect(Locale.safeParse(code).success, code).toBe(true);
    }
    for (const code of ["en_us", "EN-US", "english", ""]) {
      expect(Locale.safeParse(code).success, code).toBe(false);
    }
  });

  it("is scored in its own region when Piggy knows that storefront, else in none", () => {
    expect(regionOf("en-US")).toEqual(["us"]);
    expect(regionOf("en-AU")).toEqual(["au"]);
    expect(regionOf("en-GB")).toEqual(["gb"]);
    expect(regionOf("ja")).toEqual([]);
    expect(regionOf("pt-BR")).toEqual([]);
  });
});
