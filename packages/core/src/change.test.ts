import { describe, expect, it } from "vitest";
import { changeSources, NewChange, NewExperiment } from "./change.ts";

describe("a change", () => {
  it("is recorded by the listing's source on the day a version goes live, pointing at it", () => {
    const live = { versionId: "v-3", locale: "en-US", number: 3, note: "the new subtitle" };
    expect(changeSources.listing(live, new Date("2026-10-30T23:30:00Z"))).toEqual({
      day: "2026-10-30",
      kind: "listing",
      title: "Listing en-US: version 3 live",
      note: "the new subtitle",
      ref: "v-3",
    });
  });

  it("is added by hand with a day, a kind and a title, its note optional", () => {
    expect(
      NewChange.parse({ day: "2026-10-01", kind: "price", title: " Annual plan $34.99 " }),
    ).toEqual({ day: "2026-10-01", kind: "price", title: "Annual plan $34.99", note: "" });
    expect(NewChange.safeParse({ day: "2026-10-01", kind: "launch", title: "x" }).success).toBe(
      false,
    );
  });
});

describe("an experiment", () => {
  it("asks of one of the funnel's four rates, fourteen days a side and two settling by default", () => {
    expect(NewExperiment.parse({ question: "More downloads?", rate: "downloads" })).toEqual({
      question: "More downloads?",
      rate: "downloads",
      days: 14,
      settle: 2,
      filter: null,
    });
    expect(NewExperiment.safeParse({ question: "?", rate: "impressions" }).success).toBe(false);
    expect(
      NewExperiment.parse({
        question: "In Australia?",
        rate: "page_views",
        filter: { dim: "country", value: "au" },
      }).filter,
    ).toEqual({ dim: "country", value: "au" });
  });
});
