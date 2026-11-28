import { describe, expect, it } from "vitest";
import { awarenessDays } from "./awareness.ts";
import { holidayOn } from "./holidays.ts";
import { type HolidayOn, occurrenceOf, type Rule } from "./rules.ts";

/** A rule that names no holiday never asks for one. */
const noHolidays: HolidayOn = () => {
  throw new Error("this rule names no holiday");
};

describe("the nth weekday", () => {
  const melanomaMonday: Rule = { kind: "nth-weekday", month: 5, weekday: "monday", n: 1 };

  it("is the first Monday of May: May 1, 2026 is a Friday, so the Monday after, the 4th", () => {
    expect(occurrenceOf(melanomaMonday, 2026, noHolidays)).toEqual({
      date: "2026-05-04",
      span: "day",
    });
    // May 1, 2027 is a Saturday: the 3rd.
    expect(occurrenceOf(melanomaMonday, 2027, noHolidays)?.date).toBe("2027-05-03");
    // May 1, 2028 is a Monday: the day itself.
    expect(occurrenceOf(melanomaMonday, 2028, noHolidays)?.date).toBe("2028-05-01");
  });

  it("counts on by weeks, and names no day where the month has no such weekday", () => {
    const thirdSunday: Rule = { kind: "nth-weekday", month: 11, weekday: "sunday", n: 3 };
    expect(occurrenceOf(thirdSunday, 2026, noHolidays)?.date).toBe("2026-11-15");
    // February 2026 starts on a Sunday: its Mondays are the 2nd, 9th, 16th and 23rd.
    const fifthMonday: Rule = { kind: "nth-weekday", month: 2, weekday: "monday", n: 5 };
    expect(occurrenceOf(fifthMonday, 2026, noHolidays)).toBeUndefined();
  });
});

describe("the Friday before a named holiday", () => {
  const dontFryDay: Rule = { kind: "weekday-before", weekday: "friday", holiday: "Memorial Day" };

  it("is the Friday before Memorial Day: May 22, 2026 and May 28, 2027", () => {
    // Memorial Day is the last Monday of May. May 31, 2026 is a Sunday, so it
    // is May 25, and the Friday before is three days earlier, the 22nd.
    expect(holidayOn("us", 2026)("Memorial Day")).toBe("2026-05-25");
    expect(occurrenceOf(dontFryDay, 2026, holidayOn("us", 2026))).toEqual({
      date: "2026-05-22",
      span: "day",
    });
    // May 31, 2027 is a Monday, so it is Memorial Day, and the Friday before is the 28th.
    expect(holidayOn("us", 2027)("Memorial Day")).toBe("2027-05-31");
    expect(occurrenceOf(dontFryDay, 2027, holidayOn("us", 2027))?.date).toBe("2027-05-28");
  });

  it("is a whole week back when the holiday is itself that weekday", () => {
    // Good Friday 2026 is April 3: the Friday before it is March 27.
    const rule: Rule = { kind: "weekday-before", weekday: "friday", holiday: "Good Friday" };
    expect(occurrenceOf(rule, 2026, holidayOn("au", 2026))?.date).toBe("2026-03-27");
  });

  it("names no day in a country without the holiday", () => {
    expect(occurrenceOf(dontFryDay, 2026, holidayOn("au", 2026))).toBeUndefined();
  });
});

describe("a fixed date", () => {
  it("is the same day each year, and none where the year lacks it", () => {
    const leapDay: Rule = { kind: "date", month: 2, day: 29 };
    expect(occurrenceOf(leapDay, 2028, noHolidays)?.date).toBe("2028-02-29");
    expect(occurrenceOf(leapDay, 2027, noHolidays)).toBeUndefined();
  });
});

describe("a month", () => {
  it("runs from its first day to its last", () => {
    const may: Rule = { kind: "month", month: 5 };
    expect(occurrenceOf(may, 2026, noHolidays)).toEqual({
      date: "2026-05-01",
      until: "2026-05-31",
      span: "month",
    });
    const february: Rule = { kind: "month", month: 2 };
    expect(occurrenceOf(february, 2028, noHolidays)?.until).toBe("2028-02-29");
  });
});

describe("a week", () => {
  it("runs its days from the day its rule names, both ends included", () => {
    const week: Rule = {
      kind: "week",
      starts: { kind: "nth-weekday", month: 5, weekday: "monday", n: 2 },
      days: 7,
    };
    expect(occurrenceOf(week, 2026, noHolidays)).toEqual({
      date: "2026-05-11",
      until: "2026-05-17",
      span: "week",
    });
  });

  it("can cross the end of a year", () => {
    const week: Rule = { kind: "week", starts: { kind: "date", month: 12, day: 28 }, days: 7 };
    expect(occurrenceOf(week, 2026, noHolidays)?.until).toBe("2027-01-03");
  });
});

describe("the awareness table", () => {
  const row = (name: string) => {
    const found = awarenessDays.find((r) => r.name === name);
    if (!found) throw new Error(`no row ${name}`);
    return found;
  };

  it("gives National Skin Cancer Action Week the dates Cancer Council publishes, Sunday to Sunday", () => {
    const { rule, countries } = row("National Skin Cancer Action Week");
    expect(countries).toEqual(["au"]);
    const weeks = [2026, 2027, 2028].map((year) => occurrenceOf(rule, year, holidayOn("au", year)));
    expect(weeks).toEqual([
      { date: "2026-11-15", until: "2026-11-22", span: "week" },
      { date: "2027-11-21", until: "2027-11-28", span: "week" },
      { date: "2028-11-19", until: "2028-11-26", span: "week" },
    ]);
  });

  it("gives Sun Awareness Week the 2026 dates the British Association of Dermatologists publishes", () => {
    const { rule } = row("Sun Awareness Week");
    expect(occurrenceOf(rule, 2026, holidayOn("gb", 2026))).toEqual({
      date: "2026-05-11",
      until: "2026-05-17",
      span: "week",
    });
  });

  it("gives the US the whole of May for Skin Cancer Awareness Month", () => {
    const { rule, countries } = row("Skin Cancer Awareness Month");
    expect(countries).toEqual(["us"]);
    expect([2026, 2027].map((year) => occurrenceOf(rule, year, holidayOn("us", year)))).toEqual([
      { date: "2026-05-01", until: "2026-05-31", span: "month" },
      { date: "2027-05-01", until: "2027-05-31", span: "month" },
    ]);
  });

  it("gives Melanoma Monday the first Monday of May: May 4, 2026, as the AAD says, and May 3, 2027", () => {
    const { rule, countries } = row("Melanoma Monday");
    expect(countries).toEqual(["us"]);
    expect([2026, 2027].map((year) => occurrenceOf(rule, year, holidayOn("us", year)))).toEqual([
      { date: "2026-05-04", span: "day" },
      { date: "2027-05-03", span: "day" },
    ]);
  });

  it("gives Don't Fry Day the Friday before Memorial Day: May 22, 2026 and May 28, 2027", () => {
    const { rule, countries } = row("Don't Fry Day");
    expect(countries).toEqual(["us"]);
    expect([2026, 2027].map((year) => occurrenceOf(rule, year, holidayOn("us", year)))).toEqual([
      { date: "2026-05-22", span: "day" },
      { date: "2027-05-28", span: "day" },
    ]);
  });

  it("holds each name once, each with its subjects and its organisation's own page", () => {
    expect(new Set(awarenessDays.map((r) => r.name)).size).toBe(awarenessDays.length);
    for (const r of awarenessDays) {
      expect(r.tags.length, r.name).toBeGreaterThan(0);
      expect(r.countries.length, r.name).toBeGreaterThan(0);
      expect(new URL(r.source).protocol, r.name).toBe("https:");
    }
  });
});
