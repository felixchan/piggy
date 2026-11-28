import type { ToolContext } from "@piggy/core";
import { describe, expect, it } from "vitest";
import fixture from "../fixtures/search-uv-index-us.json" with { type: "json" };
import { AppStoreResponseError } from "./apple.ts";
import { SearchInput, SearchOutput } from "./schema.ts";
import { appStoreSearch } from "./tool.ts";

const answering = (body: unknown, status = 200): ToolContext => ({
  fetch: async () => new Response(JSON.stringify(body), { status }),
  signal: new AbortController().signal,
  log: () => {},
});

const input = SearchInput.parse({ term: "  uv index ", country: "us" });

describe("the input", () => {
  it("trims the term and defaults the limit", () => {
    expect(input).toEqual({ term: "uv index", country: "us", limit: 50 });
  });

  it("names the field it rejects", () => {
    const result = SearchInput.safeParse({ term: "uv", country: "zz", limit: 500 });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["country", "limit"]);
  });
});

describe("appStoreSearch.run", () => {
  it("asks Apple for software, in the input's country", async () => {
    let asked = "";
    await appStoreSearch.run(input, {
      ...answering(fixture),
      fetch: async (url) => {
        asked = String(url);
        return new Response(JSON.stringify(fixture));
      },
    });
    expect(asked).toBe(
      "https://itunes.apple.com/search?term=uv+index&country=us&entity=software&limit=50",
    );
  });

  it("parses the recorded response, ranked from 1 in Apple's order", async () => {
    const output = SearchOutput.parse(await appStoreSearch.run(input, answering(fixture)));
    expect(output.resultCount).toBe(44);
    expect(output.apps).toHaveLength(44);
    expect(output.apps.map((app) => app.rank)).toEqual(
      Array.from({ length: 44 }, (_, index) => index + 1),
    );
    expect(output.apps.map((app) => app.appId)).toEqual(fixture.results.map((r) => r.trackId));
    const unrated = output.apps.filter((app) => app.ratingCount === 0);
    expect(unrated.length).toBeGreaterThan(0);
    expect(unrated.every((app) => app.rating === null)).toBe(true);
    expect(output.apps[0]).toMatchObject({
      rank: 1,
      name: "UV Index Widget - Worldwide",
      ratingCount: 14572,
    });
  });

  it("throws the typed error on a malformed body", async () => {
    await expect(appStoreSearch.run(input, answering({ results: "nope" }))).rejects.toBeInstanceOf(
      AppStoreResponseError,
    );
  });

  it("throws the typed error when Apple refuses", async () => {
    await expect(appStoreSearch.run(input, answering({}, 503))).rejects.toMatchObject({
      name: "AppStoreResponseError",
      detail: { status: 503 },
    });
  });
});

describe("appStoreSearch.prefill", () => {
  it("takes a project's first term and first country", () => {
    expect(
      appStoreSearch.prefill?.({
        countries: ["au", "nz"],
        terms: ["sunscreen", "uv index"],
        competitors: [],
      }),
    ).toEqual({ term: "sunscreen", country: "au" });
  });
});

describe("appStoreSearch.recordings", () => {
  it("replays the recorded response for the search host", async () => {
    const [recording] = (await appStoreSearch.recordings?.()) ?? [];
    expect(recording?.url).toBe("https://itunes.apple.com/search");
    expect(recording?.body).toEqual(fixture);
  });
});
