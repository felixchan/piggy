import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SeedFile } from "./seed.ts";

const sample = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../seed/tidewise.json", import.meta.url)), "utf8"),
);

describe("a seed file", () => {
  it("reads the sample: Tidewise, its five watches, its draft listing and its portal", () => {
    const seed = SeedFile.parse(sample);
    expect(seed.project.slug).toBe("tidewise");
    expect(seed.watches.map((watch) => watch.tool)).toEqual([
      "appstore-search",
      "appstore-suggestions",
      "appstore-app",
      "appstore-reviews",
      "web-suggestions",
    ]);
    expect(seed.listing.locale).toBe("en-US");
    expect(seed.program).toEqual({
      goHost: "go.example.com",
      creatorsHost: "creators.example.com",
      agreementVersion: "v0",
    });
  });

  it("refuses a field it doesn't know, so a typo is never silently dropped", () => {
    expect(SeedFile.safeParse({ ...sample, watchs: [] }).success).toBe(false);
    expect(
      SeedFile.safeParse({ ...sample, watches: [{ ...sample.watches[0], enabled: true }] }).success,
    ).toBe(false);
  });
});
