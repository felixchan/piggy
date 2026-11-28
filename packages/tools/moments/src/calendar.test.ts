import { ProjectContext } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { calendar, isAbout, type OwnDate, ownMoments, projectCalendar } from "./calendar.ts";
import { HOLIDAYS_SOURCE } from "./holidays.ts";
import { leadDays } from "./leads.ts";
import { filterMoments, gather, isDue, overlaps, windowOf } from "./page.ts";
import { type Moment, MomentsInput, MomentsOutput } from "./schema.ts";
import { SKY_SOURCE } from "./sky.ts";

const au = MomentsInput.parse({ country: "au", from: "2026-11-01" });
const named = (output: { moments: readonly Moment[] }, name: string) =>
  output.moments.find((m) => m.name === name);

describe("the leads", () => {
  it("are a week for a holiday or the sky, two for an awareness day, thirty days for a week or a month", () => {
    expect(leadDays.day).toEqual({ holiday: 7, awareness: 14, sky: 7 });
    expect(leadDays.week.awareness).toBe(30);
    expect(leadDays.month.awareness).toBe(30);
  });
});

describe("the window", () => {
  it("counts its days from the first, both ends included", () => {
    expect(windowOf("2026-11-01", 120)).toEqual({ from: "2026-11-01", until: "2027-02-28" });
    expect(windowOf("2026-11-01", 1)).toEqual({ from: "2026-11-01", until: "2026-11-01" });
  });

  it("holds a month already under way, and nothing wholly before or after it", () => {
    const window = windowOf("2026-05-10", 10);
    expect(overlaps({ date: "2026-05-01", until: "2026-05-31" }, window)).toBe(true);
    expect(overlaps({ date: "2026-05-19" }, window)).toBe(true);
    expect(overlaps({ date: "2026-05-20" }, window)).toBe(false);
    expect(overlaps({ date: "2026-05-01", until: "2026-05-09" }, window)).toBe(false);
  });
});

describe("calendar", () => {
  const output = MomentsOutput.parse(calendar(au));

  it("reads 120 days from the first of November in Australia: the week, the holidays, the solstice", () => {
    expect([output.from, output.until]).toEqual(["2026-11-01", "2027-02-28"]);
    expect(named(output, "National Skin Cancer Action Week")).toEqual({
      date: "2026-11-15",
      until: "2026-11-22",
      name: "National Skin Cancer Action Week",
      kind: "awareness",
      tags: ["sun", "skin", "health"],
      country: "au",
      source:
        "https://www.cancer.org.au/cancer-information/causes-and-prevention/sun-safety/campaigns-and-events/national-skin-cancer-action-week",
      // A week: thirty days before.
      postBy: "2026-10-16",
    });
    expect(named(output, "Christmas Day")).toMatchObject({
      date: "2026-12-25",
      kind: "holiday",
      tags: [],
      source: HOLIDAYS_SOURCE,
      postBy: "2026-12-18",
    });
    expect(named(output, "December solstice: summer begins")).toMatchObject({
      date: "2026-12-22",
      kind: "sky",
      tags: ["sun", "season"],
      source: SKY_SOURCE,
      postBy: "2026-12-15",
    });
    expect(named(output, "Australia Day")?.date).toBe("2027-01-26");
  });

  it("is in order of date, and every moment is in its window", () => {
    const dates = output.moments.map((m) => m.date);
    expect(dates).toEqual([...dates].sort());
    for (const m of output.moments) expect(overlaps(m, output), m.name).toBe(true);
    expect(named(output, "Anzac Day")).toBeUndefined();
  });

  it("keeps only the kinds asked for", () => {
    const sky = calendar({ ...au, kinds: ["sky"] });
    expect(sky.moments.map((m) => m.name)).toEqual(["December solstice: summer begins"]);
  });

  it("keeps the subjects asked for, and the holidays, which are about none", () => {
    const finance = calendar({ ...au, tags: ["finance"] });
    expect(new Set(finance.moments.map((m) => m.kind))).toEqual(new Set(["holiday"]));
    const skin = calendar({ ...au, tags: ["skin"] });
    expect(named(skin, "National Skin Cancer Action Week")).toBeDefined();
    expect(named(skin, "December solstice: summer begins")).toBeUndefined();
  });

  it("holds a week begun before the window's first day", () => {
    const uk = calendar(MomentsInput.parse({ country: "gb", from: "2026-05-14", days: 3 }));
    expect(uk.moments.map((m) => m.name)).toEqual(["Sun Awareness Week"]);
  });
});

describe("isAbout", () => {
  it("keeps a moment about no subject, and every moment when none is asked for", () => {
    expect(isAbout({ tags: [] }, ["sun"])).toBe(true);
    expect(isAbout({ tags: ["skin"] }, [])).toBe(true);
    expect(isAbout({ tags: ["skin", "sun"] }, ["sun"])).toBe(true);
    expect(isAbout({ tags: ["season"] }, ["skin"])).toBe(false);
  });
});

const firstUvDay: OwnDate = {
  name: "First UV-season day, Sydney",
  countries: ["au"],
  date: "2026-11-20",
  until: null,
  leadDays: 10,
  note: "from last year's data",
};

describe("ownMoments", () => {
  it("gives a project's date one moment per country, with its own lead and note", () => {
    const both = { ...firstUvDay, countries: ["au" as const, "nz" as const], note: "" };
    expect(ownMoments([both], windowOf("2026-11-01", 30))).toEqual([
      {
        date: "2026-11-20",
        name: "First UV-season day, Sydney",
        kind: "project",
        tags: [],
        country: "au",
        source: null,
        postBy: "2026-11-10",
      },
      expect.objectContaining({ country: "nz" }),
    ]);
    expect(ownMoments([firstUvDay], windowOf("2026-12-01", 30))).toEqual([]);
  });
});

describe("gather", () => {
  it("shows an occasion shared by several countries once, with each of them", () => {
    const window = { from: "2026-12-20", days: 10 };
    const moments = (["us", "au", "nz"] as const).flatMap(
      (country) => calendar(MomentsInput.parse({ country, ...window, kinds: ["holiday"] })).moments,
    );
    expect(gather(moments).map((m) => [m.name, m.date, m.countries])).toEqual([
      ["Christmas Day", "2026-12-25", ["au", "nz", "us"]],
      ["Boxing Day", "2026-12-26", ["au", "nz"]],
    ]);
  });
});

describe("projectCalendar", () => {
  const context = ProjectContext.parse({
    countries: ["us", "au", "nz"],
    momentTags: ["sun", "skin", "health"],
  });

  it("puts the library's moments in each country and the project's own together, gathered", () => {
    const page = projectCalendar({ context, dates: [firstUvDay], from: "2026-11-01" });
    expect([page.from, page.until]).toEqual(["2026-11-01", "2027-02-28"]);
    const christmas = page.moments.find((m) => m.name === "Christmas Day");
    expect(christmas?.countries).toEqual(["au", "nz", "us"]);
    const own = page.moments.find((m) => m.kind === "project");
    expect(own).toMatchObject({
      countries: ["au"],
      postBy: "2026-11-10",
      note: "from last year's data",
    });
    const december = page.moments.filter((m) => m.kind === "sky" && m.date.startsWith("2026-12"));
    expect(december.map((m) => [m.name, m.date, m.countries])).toEqual([
      ["December solstice: winter begins", "2026-12-21", ["us"]],
      ["December solstice: summer begins", "2026-12-22", ["au", "nz"]],
    ]);
  });

  it("narrows to a country and a kind", () => {
    const { moments } = projectCalendar({ context, dates: [firstUvDay], from: "2026-11-01" });
    const nz = filterMoments(moments, { country: "nz" });
    expect(nz.every((m) => m.countries.includes("nz"))).toBe(true);
    expect(nz.find((m) => m.name === "National Skin Cancer Action Week")).toBeUndefined();
    expect(filterMoments(moments, { kind: "project" }).map((m) => m.name)).toEqual([
      "First UV-season day, Sydney",
    ]);
    expect(filterMoments(moments, {})).toEqual(moments);
  });
});

describe("isDue", () => {
  it("marks a post whose day to be ready is within a week, or past", () => {
    expect(isDue({ postBy: "2026-11-07" }, "2026-10-31")).toBe(true);
    expect(isDue({ postBy: "2026-11-08" }, "2026-10-31")).toBe(false);
    expect(isDue({ postBy: "2026-10-16" }, "2026-10-31")).toBe(true);
  });
});
