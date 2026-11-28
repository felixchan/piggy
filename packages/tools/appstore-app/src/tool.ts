import { defineTool } from "@piggy/core";
import { type AppleLookupResponse, LOOKUP_URL, lookupUrl, readLookupResponse } from "./apple.ts";
import { AppInput, type AppListing, AppOutput } from "./schema.ts";

type AppleApp = AppleLookupResponse["results"][number];

const listing = (app: AppleApp): AppListing => ({
  name: app.trackName,
  bundleId: app.bundleId,
  seller: app.sellerName,
  sellerId: app.artistId,
  genre: app.primaryGenreName,
  genres: app.genres,
  price: app.price ?? null,
  currency: app.currency ?? null,
  // Apple sends 0 for an app nobody has rated: that is no rating, not a bad one.
  rating: app.userRatingCount > 0 ? (app.averageUserRating ?? null) : null,
  ratingCount: app.userRatingCount,
  ratingCountCurrentVersion: app.userRatingCountForCurrentVersion,
  version: app.version,
  releaseNotes: app.releaseNotes ?? null,
  releaseDate: app.releaseDate,
  updatedAt: app.currentVersionReleaseDate,
  minimumOsVersion: app.minimumOsVersion ?? null,
  fileSizeBytes: app.fileSizeBytes ?? null,
  contentRating: app.contentAdvisoryRating ?? null,
  languages: app.languageCodesISO2A,
  description: app.description,
  screenshotUrls: app.screenshotUrls,
  iconUrl: app.artworkUrl512,
  url: app.trackViewUrl,
});

export const appStoreApp = defineTool({
  id: "appstore-app",
  version: 1,
  title: "App Store listing",
  summary: "One app's listing in one country: its ratings, its version and when it last shipped.",
  input: AppInput,
  output: AppOutput,
  prefill: (context) => ({
    appId: context.competitors[0]?.appStoreId ?? context.appStoreId,
    country: context.countries[0],
  }),
  async run(input, ctx) {
    const response = await ctx.fetch(lookupUrl(input), { signal: ctx.signal });
    const body = await readLookupResponse(response);
    // An app missing from a storefront is `resultCount: 0`, an answer like any other.
    const found = body.results.find((app) => String(app.trackId) === input.appId);
    ctx.log("looked up", { appId: input.appId, country: input.country, found: Boolean(found) });
    return {
      appId: input.appId,
      country: input.country,
      fetchedAt: new Date().toISOString(),
      app: found ? listing(found) : null,
    };
  },
  recordings: async () => [
    {
      url: LOOKUP_URL,
      body: (await import("../fixtures/lookup-uvlens-us.json", { with: { type: "json" } })).default,
    },
  ],
});
