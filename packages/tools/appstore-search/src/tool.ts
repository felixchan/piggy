import { defineTool } from "@piggy/core";
import { readSearchResponse, SEARCH_URL, searchUrl } from "./apple.ts";
import { SearchInput, SearchOutput } from "./schema.ts";

export const appStoreSearch = defineTool({
  id: "appstore-search",
  version: 1,
  title: "App Store search",
  summary: "The apps Apple's search returns for one term in one country, in order.",
  input: SearchInput,
  output: SearchOutput,
  prefill: (context) => ({ term: context.terms[0], country: context.countries[0] }),
  async run(input, ctx) {
    const response = await ctx.fetch(searchUrl(input), { signal: ctx.signal });
    const body = await readSearchResponse(response);
    ctx.log("searched", { term: input.term, country: input.country, results: body.resultCount });
    return {
      term: input.term,
      country: input.country,
      fetchedAt: new Date().toISOString(),
      resultCount: body.resultCount,
      apps: body.results.map((app, index) => ({
        rank: index + 1,
        appId: app.trackId,
        bundleId: app.bundleId,
        name: app.trackName,
        seller: app.sellerName,
        genre: app.primaryGenreName,
        price: app.price ?? null,
        currency: app.currency ?? null,
        // Apple sends 0 for an app nobody has rated: that is no rating, not a bad one.
        rating: app.userRatingCount > 0 ? (app.averageUserRating ?? null) : null,
        ratingCount: app.userRatingCount,
        releaseDate: app.releaseDate,
        updatedAt: app.currentVersionReleaseDate,
        url: app.trackViewUrl,
        iconUrl: app.artworkUrl100,
      })),
    };
  },
  recordings: async () => [
    {
      url: SEARCH_URL,
      body: (await import("../fixtures/search-uv-index-us.json", { with: { type: "json" } }))
        .default,
    },
  ],
});
