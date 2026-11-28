import { AppStoreId, Storefront } from "@piggy/core";
import { z } from "zod";

export const AppInput = z.object({
  appId: AppStoreId,
  country: Storefront,
});
export type AppInput = z.infer<typeof AppInput>;

/** One app's listing in one storefront, as Apple's lookup returned it. */
export const AppListing = z.object({
  name: z.string(),
  bundleId: z.string(),
  seller: z.string(),
  sellerId: z.number().int(),
  genre: z.string(),
  genres: z.array(z.string()),
  price: z.number().nullable(),
  currency: z.string().nullable(),
  /** The average rating; null when nobody in this storefront has rated it. */
  rating: z.number().nullable(),
  ratingCount: z.number().int().nonnegative(),
  ratingCountCurrentVersion: z.number().int().nonnegative(),
  version: z.string(),
  releaseNotes: z.string().nullable(),
  /** When the app first came out. */
  releaseDate: z.string(),
  /** When the current version came out. */
  updatedAt: z.string(),
  minimumOsVersion: z.string().nullable(),
  fileSizeBytes: z.number().int().nonnegative().nullable(),
  contentRating: z.string().nullable(),
  /** ISO 639-1 codes, upper case, as Apple sends them. */
  languages: z.array(z.string()),
  description: z.string(),
  screenshotUrls: z.array(z.string()),
  iconUrl: z.string(),
  url: z.string(),
});
export type AppListing = z.infer<typeof AppListing>;

export const AppOutput = z.object({
  appId: AppStoreId,
  country: Storefront,
  fetchedAt: z.iso.datetime(),
  /** Null when the app is not in this storefront: a valid answer, not an error. */
  app: AppListing.nullable(),
});
export type AppOutput = z.infer<typeof AppOutput>;
