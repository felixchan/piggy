import type { ToolContext } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { calendar } from "./calendar.ts";
import { MomentsInput, MomentsOutput } from "./schema.ts";
import { moments } from "./tool.ts";

const ctx: ToolContext = {
  fetch: async () => {
    throw new Error("the moments tool reads nothing outside");
  },
  signal: new AbortController().signal,
  log: () => {},
};

describe("the input", () => {
  it("defaults to today, 120 days, every subject and every kind", () => {
    const input = MomentsInput.parse({ country: "us" });
    expect(input).toEqual({
      country: "us",
      from: new Date().toISOString().slice(0, 10),
      days: 120,
      tags: [],
      kinds: ["holiday", "awareness", "sky"],
    });
  });

  it("names the field it rejects", () => {
    const result = MomentsInput.safeParse({
      country: "zz",
      from: "2026-13-01",
      days: 401,
      tags: ["Sun Safety"],
      kinds: [],
    });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([
      "country",
      "from",
      "days",
      "tags",
      "kinds",
    ]);
  });
});

describe("moments.run", () => {
  it("is the calendar, and touches nothing outside", async () => {
    const input = MomentsInput.parse({ country: "au", from: "2026-11-01" });
    const output = MomentsOutput.parse(await moments.run(input, ctx));
    expect(output).toEqual(calendar(input));
  });

  it("has no recordings: there is nothing outside to replay", () => {
    expect(moments.recordings).toBeUndefined();
  });
});

describe("moments.prefill", () => {
  it("takes the project's first country and its subjects", () => {
    expect(
      moments.prefill?.({
        countries: ["au", "us"],
        competitors: [],
        terms: ["uv index"],
        momentTags: ["sun", "skin"],
      }),
    ).toEqual({ country: "au", tags: ["sun", "skin"] });
  });
});
