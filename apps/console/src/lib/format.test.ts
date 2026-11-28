import { describe, expect, it } from "vitest";
import {
  ago,
  counted,
  inputLine,
  known,
  lines,
  megabytes,
  moveLabel,
  price,
  rate,
  signed,
  took,
} from "./format.ts";

describe("format", () => {
  it("writes a count, or a dash for none; a rate as a percentage", () => {
    expect([known(1204), known(0), known(null)]).toEqual(["1,204", "0", "–"]);
    expect([
      rate({ value: 1 / 3 }),
      rate({ value: 0.25 }),
      rate({ value: null }),
      rate(null),
    ]).toEqual(["33.3%", "25%", "–", "–"]);
  });

  it("writes any tool's input as one line, in order", () => {
    expect(inputLine({ term: "uv index", country: "us", limit: 50 })).toBe("uv index · us · 50");
    expect(inputLine({ term: "sunscreen", expand: true, country: "us" })).toBe(
      "sunscreen · expand · us",
    );
    expect(inputLine({ term: "uv", expand: false, country: "nz" })).toBe("uv · nz");
  });

  it("says how long a run took, or nothing when it has not ended", () => {
    expect(took("2026-10-30T07:00:00.000Z", "2026-10-30T07:00:01.250Z")).toBe("1.3 s");
    expect(took("2026-10-30T07:00:00.000Z", null)).toBe("–");
  });

  it("says when, relative to now", () => {
    const now = Date.parse("2026-10-30T07:00:00.000Z");
    expect(ago("2026-10-30T06:57:00.000Z", now)).toBe("3 minutes ago");
  });

  it("reads a text box one entry a line", () => {
    expect(lines(" uv index \n\nsunscreen\n")).toEqual(["uv index", "sunscreen"]);
  });

  it("labels each kind of move", () => {
    expect(
      [
        { kind: "up", by: 2 },
        { kind: "down", by: 1 },
        { kind: "same", by: 0 },
        { kind: "new" },
        { kind: "gone" },
        undefined,
      ].map((m) => moveLabel(m as Parameters<typeof moveLabel>[0])),
    ).toEqual(["▲ 2", "▼ 1", "–", "new", "gone", ""]);
  });

  it("signs a change, and leaves no change unsigned", () => {
    expect([signed(14), signed(-2), signed(0), signed(0.0612, 2)]).toEqual([
      "+14",
      "-2",
      "0",
      "+0.06",
    ]);
  });

  it("says a price, free, or nothing", () => {
    expect([price(0, "USD"), price(2.99, "USD"), price(null, null)]).toEqual([
      "Free",
      "$2.99",
      "–",
    ]);
  });

  it("says a size in megabytes", () => {
    expect(megabytes(74_110_976)).toBe("74.1 MB");
  });

  it("counts a noun, singular for one", () => {
    expect([
      counted(1, "review", "reviews"),
      counted(0, "review", "reviews"),
      counted(1204, "wish", "wishes"),
    ]).toEqual(["1 review", "0 reviews", "1,204 wishes"]);
  });
});
