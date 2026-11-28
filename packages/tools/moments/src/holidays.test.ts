import { describe, expect, it } from "vitest";
import { publicHolidays } from "./holidays.ts";

const on = (country: "us" | "au" | "nz", year: number) =>
  Object.fromEntries(publicHolidays(country, year).map((h) => [h.name, h.date]));

describe("public holidays", () => {
  it("knows the US's 2026 dates, and no observances", () => {
    const us = on("us", 2026);
    expect(us).toMatchObject({
      "Martin Luther King Jr. Day": "2026-01-19",
      "Memorial Day": "2026-05-25",
      "Independence Day": "2026-07-04",
      "Thanksgiving Day": "2026-11-26",
      "Christmas Day": "2026-12-25",
    });
    expect(Object.keys(us)).not.toContain("Mother's Day");
  });

  it("knows Australia's national 2026 dates, the states' left out", () => {
    expect(on("au", 2026)).toMatchObject({
      "Australia Day": "2026-01-26",
      "Good Friday": "2026-04-03",
      "Anzac Day": "2026-04-25",
      "Boxing Day": "2026-12-26",
    });
    // Melbourne Cup Day is Victoria's alone.
    expect(Object.keys(on("au", 2026))).not.toContain("Melbourne Cup");
  });

  it("knows New Zealand's 2026 dates, Matariki among them", () => {
    expect(on("nz", 2026)).toMatchObject({
      "Waitangi Day": "2026-02-06",
      Matariki: "2026-07-10",
      "Labour Day": "2026-10-26",
    });
  });

  it("leaves out a substitute day off: Boxing Day 2026 is a Saturday", () => {
    const names = publicHolidays("au", 2026).map((h) => h.name);
    expect(names.filter((name) => name.startsWith("Boxing Day"))).toEqual(["Boxing Day"]);
  });

  it("gives each in order of date", () => {
    const dates = publicHolidays("nz", 2026).map((h) => h.date);
    expect(dates).toEqual([...dates].sort());
  });
});
