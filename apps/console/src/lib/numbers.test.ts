import { describe, expect, it } from "vitest";
import type { SeriesReply } from "./api.ts";
import { addsUpCaption, chartOf, missingSentence, shadeOf, valueIn, windowOf } from "./numbers.ts";

const now = new Date("2026-10-30T15:00:00Z");

describe("the numbers page's helpers", () => {
  it("takes the last complete days by default, 28 of them, or two dates in order", () => {
    expect(windowOf({}, now)).toEqual({ from: "2026-10-02", until: "2026-10-29" });
    expect(windowOf({ window: "7" }, now)).toEqual({ from: "2026-10-23", until: "2026-10-29" });
    expect(windowOf({ from: "2026-09-01", until: "2026-09-30" }, now)).toEqual({
      from: "2026-09-01",
      until: "2026-09-30",
    });
    // Out of order: the default again.
    expect(windowOf({ from: "2026-09-30", until: "2026-09-01" }, now).from).toBe("2026-10-02");
  });

  it("says in words how each rule makes a week", () => {
    expect(addsUpCaption("sum", "week")).toBe("A week is the sum of its days.");
    expect(addsUpCaption("last", "month")).toBe("A month is its last day's.");
    expect(addsUpCaption("mean", "day")).toBe("A week is the mean of its days.");
    expect(addsUpCaption({ weightedBy: "web.impressions" }, "week")).toBe(
      "A week is weighted by search impressions.",
    );
  });

  it("names a source's missing days, and counts a long run of them", () => {
    expect(missingSentence("App Store Connect", [])).toBeNull();
    expect(missingSentence("App Store Connect", ["2026-10-29"])).toBe(
      "App Store Connect has nothing yet for Oct 29.",
    );
    expect(missingSentence("RevenueCat", ["2026-10-27", "2026-10-28", "2026-10-29"])).toBe(
      "RevenueCat has nothing yet for Oct 27, Oct 28 and Oct 29.",
    );
    expect(
      missingSentence("RevenueCat", ["2026-10-01", "2026-10-02", "2026-10-09", "2026-10-29"]),
    ).toBe("RevenueCat has nothing yet for 4 days of the window, Oct 1 to Oct 29 among them.");
  });

  it("writes a value in its unit, and shades a share in five steps", () => {
    expect(valueIn.money(844.41, "USD")).toBe("$844.41");
    expect(valueIn.money(844.41, "EUR")).toBe("€844.41");
    expect(valueIn.count(36537, "USD")).toBe("36,537");
    expect(valueIn.ratio(0.045, "USD")).toBe("4.5%");
    expect(shadeOf(0)).toBe("bg-primary/5");
    expect(shadeOf(0.6)).toBe("bg-primary/40");
    expect(shadeOf(1)).toBe("bg-primary/55");
  });

  it("draws the top five lines in the five series colours and the rest as one muted other", () => {
    const line = (key: string | null, values: number[], other?: true) => ({
      key,
      ...(other ? { other } : {}),
      points: values.map((value, i) => ({ period: `2026-10-0${i + 1}`, value })),
    });
    const series: SeriesReply = {
      metric: "store.page_views",
      unit: "count",
      grain: "day",
      by: "country",
      lines: [
        line("us", [60, 61]),
        line("GB", [50, 51]),
        line("DE", [40]),
        line("FR", [30, 31]),
        line("zz", [20, 21]),
        line(null, [9, 8], true),
      ],
    };
    const { rows, config } = chartOf(series);
    expect(Object.keys(config)).toEqual(["s0", "s1", "s2", "s3", "s4", "other"]);
    expect(config.s0).toEqual({ label: "United States", color: "var(--series-1)" });
    expect(config.s1?.label).toBe("United Kingdom");
    expect(config.s4).toEqual({ label: "zz", color: "var(--series-5)" });
    expect(config.other).toEqual({ label: "Other", color: "var(--muted-foreground)" });
    // One row per period; a line with no value that period leaves its cell out, never 0.
    expect(rows).toEqual([
      { period: "2026-10-01", s0: 60, s1: 50, s2: 40, s3: 30, s4: 20, other: 9 },
      { period: "2026-10-02", s0: 61, s1: 51, s3: 31, s4: 21, other: 8 },
    ]);
    // Unsplit, the one line is named by its metric.
    const one = chartOf({ ...series, by: null, lines: [line(null, [5])] });
    expect(one.config.s0?.label).toBe("Product page views");
  });
});
