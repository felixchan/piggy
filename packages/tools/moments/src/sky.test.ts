import { describe, expect, it } from "vitest";
import { dayIn, skyDays, skyInstants } from "./sky.ts";

/**
 * 2026's equinoxes and solstices as the US Naval Observatory publishes
 * them, in UTC, to the minute.
 */
const published = {
  "March equinox": "2026-03-20T14:46:00Z",
  "June solstice": "2026-06-21T08:24:00Z",
  "September equinox": "2026-09-23T00:05:00Z",
  "December solstice": "2026-12-21T20:50:00Z",
};

describe("the sky", () => {
  it("puts 2026's four instants within a minute of the published ones", () => {
    for (const { event, at } of skyInstants(2026)) {
      const minute = new Date(published[event.name]).getTime();
      // A published minute stands for the half-minute either side of it; a minute more is allowed.
      expect(Math.abs(at.getTime() - minute), event.name).toBeLessThanOrEqual(90_000);
    }
  });

  it("gives each instant its local date: a day later in Sydney for two, a day earlier in New York for one", () => {
    const dates = (country: "au" | "us") => skyDays(country, 2026).map((d) => d.date);
    expect(dates("au")).toEqual(["2026-03-21", "2026-06-21", "2026-09-23", "2026-12-22"]);
    expect(dates("us")).toEqual(["2026-03-20", "2026-06-21", "2026-09-22", "2026-12-21"]);
  });

  it("names the same December solstice summer in Australia and winter in the US", () => {
    const december = (country: "au" | "us") => skyDays(country, 2026)[3]?.name;
    expect(december("au")).toBe("December solstice: summer begins");
    expect(december("us")).toBe("December solstice: winter begins");
    expect(skyDays("nz", 2026).map((d) => d.name)).toEqual([
      "March equinox: autumn begins",
      "June solstice: winter begins",
      "September equinox: spring begins",
      "December solstice: summer begins",
    ]);
  });

  it("reads a date in a zone across daylight saving", () => {
    expect(dayIn(new Date("2026-12-21T13:00:00Z"), "Australia/Sydney")).toBe("2026-12-22");
    expect(dayIn(new Date("2026-12-21T12:59:00Z"), "Australia/Sydney")).toBe("2026-12-21");
    expect(dayIn(new Date("2026-09-23T03:59:00Z"), "America/New_York")).toBe("2026-09-22");
  });
});
