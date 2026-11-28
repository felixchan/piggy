import { describe, expect, it } from "vitest";
import { type FactLike, metricsRead, series, total } from "./series.ts";

const fact = (
  metric: FactLike["metric"],
  day: string,
  value: number,
  dims: FactLike["dims"] = {},
): FactLike => ({ metric, day, dims, value });

// Monday 26 October 2026 opens a week; Monday 2 November opens the next.
const downloads = [
  fact("store.downloads", "2026-10-26", 10, { country: "us", sourceType: "search" }),
  fact("store.downloads", "2026-10-26", 5, { country: "us", sourceType: "browse" }),
  fact("store.downloads", "2026-10-26", 3, { country: "au", sourceType: "search" }),
  fact("store.downloads", "2026-10-27", 7, { country: "us", sourceType: "search" }),
  fact("store.downloads", "2026-11-02", 4, { country: "us", sourceType: "search" }),
];

describe("series, by the metric's own rule", () => {
  it("adds a summed metric by day and by week", () => {
    expect(series(downloads, "store.downloads", { grain: "day" }).lines).toEqual([
      {
        key: null,
        points: [
          { period: "2026-10-26", value: 18 },
          { period: "2026-10-27", value: 7 },
          { period: "2026-11-02", value: 4 },
        ],
      },
    ]);
    expect(series(downloads, "store.downloads", { grain: "week" }).lines[0]?.points).toEqual([
      { period: "2026-10-26", value: 25 },
      { period: "2026-11-02", value: 4 },
    ]);
  });

  it("splits by a dimension, and keeps only what `where` names", () => {
    const byCountry = series(downloads, "store.downloads", { grain: "week", by: "country" });
    expect(byCountry.by).toBe("country");
    expect(byCountry.lines).toEqual([
      { key: "au", points: [{ period: "2026-10-26", value: 3 }] },
      {
        key: "us",
        points: [
          { period: "2026-10-26", value: 22 },
          { period: "2026-11-02", value: 4 },
        ],
      },
    ]);
    const search = series(downloads, "store.downloads", {
      grain: "month",
      where: { sourceType: "search" },
    });
    expect(search.lines[0]?.points).toEqual([
      { period: "2026-10-01", value: 20 },
      { period: "2026-11-01", value: 4 },
    ]);
  });

  it("takes the last day of a `last` metric, its dims added", () => {
    const active = [
      fact("subs.active", "2026-10-26", 100, { country: "us" }),
      fact("subs.active", "2026-10-26", 20, { country: "au" }),
      fact("subs.active", "2026-10-27", 104, { country: "us" }),
      fact("subs.active", "2026-10-28", 103, { country: "us" }),
      fact("subs.active", "2026-10-28", 22, { country: "au" }),
    ];
    expect(series(active, "subs.active", { grain: "week" }).lines[0]?.points).toEqual([
      { period: "2026-10-26", value: 125 },
    ]);
  });

  it("averages a `mean` metric over its days: a day's unique devices are never summed", () => {
    const devices = [
      fact("store.active_devices", "2026-10-26", 40, { country: "us" }),
      fact("store.active_devices", "2026-10-26", 10, { country: "au" }),
      fact("store.active_devices", "2026-10-27", 60, { country: "us" }),
      fact("store.active_devices", "2026-10-27", 10, { country: "au" }),
    ];
    // Days of 50 and 70: the week is 60, not 120.
    expect(total(devices, "store.active_devices")).toBe(60);
  });

  it("weighs a position by the impressions of its own day and dims", () => {
    const web = [
      fact("web.position", "2026-10-26", 2, { page: "/a", country: "us" }),
      fact("web.impressions", "2026-10-26", 100, { page: "/a", country: "us" }),
      fact("web.position", "2026-10-26", 10, { page: "/b", country: "us" }),
      fact("web.impressions", "2026-10-26", 50, { page: "/b", country: "us" }),
      fact("web.position", "2026-10-27", 4, { page: "/a", country: "us" }),
      fact("web.impressions", "2026-10-27", 50, { page: "/a", country: "us" }),
      // No impressions beside it: it weighs nothing.
      fact("web.position", "2026-10-27", 1, { page: "/c", country: "us" }),
    ];
    // (2×100 + 10×50 + 4×50) ÷ (100 + 50 + 50) = 900 ÷ 200.
    expect(total(web, "web.position")).toBe(4.5);
    expect(series(web, "web.position", { grain: "day" }).lines[0]?.points).toEqual([
      { period: "2026-10-26", value: 700 / 150 },
      { period: "2026-10-27", value: 4 },
    ]);
  });

  it("keeps the top lines, and makes the rest one line by the metric's own rule", () => {
    const countries = ["us", "au", "gb", "ca", "nz", "ie", "sg"];
    const many = countries.flatMap((country, i) => [
      fact("store.downloads", "2026-10-26", 70 - i * 10, { country }),
      fact("store.downloads", "2026-10-27", 1, { country }),
    ]);
    const split = series(many, "store.downloads", { grain: "week", by: "country", top: 5 });
    expect(split.lines.map((l) => [l.key, l.other ?? false, l.points[0]?.value])).toEqual([
      ["us", false, 71],
      ["au", false, 61],
      ["gb", false, 51],
      ["ca", false, 41],
      ["nz", false, 31],
      // ie (20 + 1) and sg (10 + 1), added as downloads add.
      [null, true, 32],
    ]);
    // A position's "other" is weighed by its own impressions, never an average of averages.
    const web = [
      fact("web.position", "2026-10-26", 1, { page: "/a" }),
      fact("web.impressions", "2026-10-26", 300, { page: "/a" }),
      fact("web.position", "2026-10-26", 2, { page: "/b" }),
      fact("web.impressions", "2026-10-26", 100, { page: "/b" }),
      fact("web.position", "2026-10-26", 10, { page: "/c" }),
      fact("web.impressions", "2026-10-26", 30, { page: "/c" }),
    ];
    const pages = series(web, "web.position", { grain: "day", by: "page", top: 1 });
    expect(pages.lines.map((l) => [l.key, l.points[0]?.value])).toEqual([
      ["/a", 1],
      [null, (2 * 100 + 10 * 30) / 130],
    ]);
    // Fewer lines than the top: no "other".
    expect(
      series(many, "store.downloads", { grain: "day", by: "country", top: 9 }).lines,
    ).toHaveLength(7);
  });

  it("knows nothing of a metric with no facts: null, never 0", () => {
    expect(total(downloads, "store.page_views")).toBeNull();
    expect(series(downloads, "store.page_views", { grain: "day" }).lines).toEqual([]);
  });
});

describe("metricsRead", () => {
  it("names a weighted metric's weight beside it", () => {
    expect(metricsRead("web.position")).toEqual(["web.position", "web.impressions"]);
    expect(metricsRead("store.downloads")).toEqual(["store.downloads"]);
  });
});
