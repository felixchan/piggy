import { describe, expect, it } from "vitest";
import { NewMoment } from "./moment.ts";

describe("NewMoment", () => {
  it("fills the lead and the note, and takes a last day on or after the first", () => {
    expect(
      NewMoment.parse({ name: " First UV day ", countries: ["au"], date: "2026-11-20" }),
    ).toEqual({
      name: "First UV day",
      countries: ["au"],
      date: "2026-11-20",
      leadDays: 14,
      note: "",
    });
    expect(
      NewMoment.safeParse({ name: "x", countries: ["au"], date: "2026-11-20", until: "2026-11-20" })
        .success,
    ).toBe(true);
  });

  it("names the field it rejects", () => {
    const result = NewMoment.safeParse({
      name: "",
      countries: [],
      date: "2026-11-20",
      until: "2026-11-19",
      leadDays: -1,
    });
    expect(result.error?.issues.map((issue) => issue.path.join("."))).toEqual([
      "name",
      "countries",
      "leadDays",
      "until",
    ]);
    const backwards = NewMoment.safeParse({
      name: "x",
      countries: ["au"],
      date: "2026-11-20",
      until: "2026-11-19",
    });
    expect(backwards.error?.issues.map((issue) => issue.path.join("."))).toEqual(["until"]);
  });
});
