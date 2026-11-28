import { Storefront } from "@piggy/core";
import { z } from "zod";

export const SearchInput = z.object({
  term: z.string().trim().min(1).max(100),
  country: Storefront,
  limit: z.number().int().min(1).max(200).default(50),
});
export type SearchInput = z.infer<typeof SearchInput>;

export const SearchApp = z.object({
  /** 1-based, in the order Apple returned. */
  rank: z.number().int().positive(),
  appId: z.number().int(),
  bundleId: z.string(),
  name: z.string(),
  seller: z.string(),
  genre: z.string(),
  price: z.number().nullable(),
  currency: z.string().nullable(),
  rating: z.number().nullable(),
  ratingCount: z.number().int().nonnegative(),
  releaseDate: z.string(),
  updatedAt: z.string(),
  url: z.string(),
  iconUrl: z.string(),
});
export type SearchApp = z.infer<typeof SearchApp>;

export const SearchOutput = z.object({
  term: z.string(),
  country: Storefront,
  fetchedAt: z.iso.datetime(),
  resultCount: z.number().int().nonnegative(),
  apps: z.array(SearchApp),
});
export type SearchOutput = z.infer<typeof SearchOutput>;
