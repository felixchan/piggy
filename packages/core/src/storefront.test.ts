import { describe, expect, it } from "vitest";
import {
  countryOfAlpha3,
  hemisphereOf,
  storeFrontId,
  storefrontName,
  storefronts,
  storefrontZone,
  territoryOf,
} from "./storefront.ts";

describe("the storefront table", () => {
  it("reads a row by its code", () => {
    expect(storefrontName("nz")).toBe("New Zealand");
    expect(storeFrontId("us")).toBe(143441);
    expect([territoryOf("us"), territoryOf("au"), territoryOf("nz")]).toEqual([
      "USA",
      "AUS",
      "NZL",
    ]);
  });

  it("holds each code and each of Apple's ids once", () => {
    expect(new Set(storefronts.map((s) => s.code)).size).toBe(storefronts.length);
    expect(new Set(storefronts.map((s) => s.storeFrontId)).size).toBe(storefronts.length);
  });

  it("gives every storefront its alpha-3 code, each once", () => {
    for (const s of storefronts) expect(s.alpha3, s.code).toMatch(/^[a-z]{3}$/);
    expect(new Set(storefronts.map((s) => s.alpha3)).size).toBe(storefronts.length);
    expect(
      Object.fromEntries(storefronts.map((s) => [s.alpha3, countryOfAlpha3(s.alpha3)])),
    ).toEqual({
      usa: "us",
      aus: "au",
      nzl: "nz",
      gbr: "gb",
      irl: "ie",
      can: "ca",
      sgp: "sg",
      jpn: "jp",
      kor: "kr",
      deu: "de",
      fra: "fr",
    });
  });

  it("reads an alpha-3 code in either case, and keeps one it doesn't know as it came", () => {
    expect(countryOfAlpha3("USA")).toBe("us");
    expect(countryOfAlpha3("bra")).toBe("bra");
    expect(countryOfAlpha3("zzz")).toBe("zzz");
    expect(countryOfAlpha3("MDV")).toBe("MDV");
  });

  it("gives every storefront a time zone the runtime knows, and its hemisphere", () => {
    for (const s of storefronts) {
      expect(() => new Intl.DateTimeFormat("en", { timeZone: s.zone }), s.code).not.toThrow();
    }
    expect(storefrontZone("us")).toBe("America/New_York");
    expect(storefrontZone("au")).toBe("Australia/Sydney");
    expect(storefronts.filter((s) => s.hemisphere === "south").map((s) => s.code)).toEqual([
      "au",
      "nz",
    ]);
    expect(hemisphereOf("gb")).toBe("north");
  });
});
