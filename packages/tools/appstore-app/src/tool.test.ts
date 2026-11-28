import type { ToolContext } from "@piggy/core";
import { describe, expect, it } from "vitest";
import fixture from "../fixtures/lookup-uvlens-us.json" with { type: "json" };
import { AppStoreLookupError } from "./apple.ts";
import { AppInput, AppOutput } from "./schema.ts";
import { appStoreApp } from "./tool.ts";

const answering = (body: unknown, status = 200): ToolContext => ({
  fetch: async () => new Response(JSON.stringify(body), { status }),
  signal: new AbortController().signal,
  log: () => {},
});

const input = AppInput.parse({ appId: "1060878359", country: "us" });

describe("the input", () => {
  it("names the fields it rejects", () => {
    const result = AppInput.safeParse({ appId: "uvlens", country: "zz" });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["appId", "country"]);
  });
});

describe("appStoreApp.run", () => {
  it("asks Apple's lookup for the app, in the input's country", async () => {
    let asked = "";
    let agent: string | null = null;
    await appStoreApp.run(input, {
      ...answering(fixture),
      fetch: async (url, init) => {
        asked = String(url);
        agent = new Headers(init?.headers).get("User-Agent");
        return new Response(JSON.stringify(fixture));
      },
    });
    expect(asked).toBe("https://itunes.apple.com/lookup?id=1060878359&country=us&entity=software");
    // The gentle fetch says who is asking; the tool sets no agent of its own.
    expect(agent).toBeNull();
  });

  it("parses the recorded listing", async () => {
    const output = AppOutput.parse(await appStoreApp.run(input, answering(fixture)));
    expect(output).toMatchObject({ appId: "1060878359", country: "us" });
    expect(output.app).toMatchObject({
      name: "UVLens - UV Index",
      bundleId: "com.spark64.uvlens.mobile",
      seller: "ElementX Limited",
      sellerId: 931762478,
      genre: "Health & Fitness",
      genres: ["Health & Fitness", "Weather"],
      price: 0,
      currency: "USD",
      ratingCount: 244,
      ratingCountCurrentVersion: 244,
      version: "3.17.0",
      releaseDate: "2016-06-21T06:13:06Z",
      updatedAt: "2026-10-27T02:16:38Z",
      minimumOsVersion: "16.4",
      fileSizeBytes: 74110976,
      contentRating: "4+",
      url: "https://apps.apple.com/us/app/uvlens-uv-index/id1060878359?uo=4",
    });
    expect(output.app?.rating).toBeCloseTo(3.31148);
    expect(output.app?.languages).toHaveLength(10);
    expect(output.app?.screenshotUrls).toHaveLength(6);
    expect(output.app?.releaseNotes).toMatch(/^Enhanced widgets/);
  });

  it("reads an app missing from the storefront as no listing, not an error", async () => {
    const output = await appStoreApp.run(input, answering({ resultCount: 0, results: [] }));
    expect(output.app).toBeNull();
    expect(AppOutput.safeParse(output).success).toBe(true);
  });

  it("reads an unrated app as no rating", async () => {
    const [app] = fixture.results;
    const unrated = {
      resultCount: 1,
      results: [{ ...app, userRatingCount: 0, averageUserRating: 0 }],
    };
    const output = await appStoreApp.run(input, answering(unrated));
    expect(output.app).toMatchObject({ rating: null, ratingCount: 0 });
  });

  it("throws the typed error on a malformed body", async () => {
    await expect(appStoreApp.run(input, answering({ results: "nope" }))).rejects.toBeInstanceOf(
      AppStoreLookupError,
    );
  });

  it("throws the typed error when Apple refuses", async () => {
    await expect(appStoreApp.run(input, answering({}, 503))).rejects.toMatchObject({
      name: "AppStoreLookupError",
      detail: { status: 503 },
    });
  });
});

describe("appStoreApp.prefill", () => {
  it("takes the first competitor and the first country", () => {
    expect(
      appStoreApp.prefill?.({
        countries: ["au", "nz"],
        appStoreId: "1",
        competitors: [
          { appStoreId: "2", name: "Two" },
          { appStoreId: "3", name: "Three" },
        ],
        terms: [],
      }),
    ).toEqual({ appId: "2", country: "au" });
  });

  it("takes the project's own app when it has no competitors", () => {
    expect(
      appStoreApp.prefill?.({ countries: ["us"], appStoreId: "1", competitors: [], terms: [] }),
    ).toEqual({ appId: "1", country: "us" });
  });

  it("fills nothing from an empty project", () => {
    expect(appStoreApp.prefill?.({ countries: [], competitors: [], terms: [] })).toEqual({});
  });
});

describe("appStoreApp.recordings", () => {
  it("replays the recorded listing for the lookup host", async () => {
    const [recording] = (await appStoreApp.recordings?.()) ?? [];
    expect(recording?.url).toBe("https://itunes.apple.com/lookup");
    expect(recording?.body).toEqual(fixture);
  });
});
