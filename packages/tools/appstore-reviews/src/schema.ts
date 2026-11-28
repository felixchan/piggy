import { AppStoreId, Storefront } from "@piggy/core";
import { z } from "zod";

export const ReviewsInput = z.object({
  appId: AppStoreId,
  country: Storefront,
});
export type ReviewsInput = z.infer<typeof ReviewsInput>;

/** One review as the store's page shows it. Who wrote it is never kept. */
export const Review = z.object({
  /** Apple's own id for the review: the same review keeps it from run to run. */
  id: z.string(),
  rating: z.number().int().min(1).max(5),
  title: z.string(),
  body: z.string(),
  /** When it was written, or last edited. */
  date: z.iso.datetime(),
});
export type Review = z.infer<typeof Review>;

export const ReviewsOutput = z.object({
  appId: AppStoreId,
  country: Storefront,
  fetchedAt: z.iso.datetime(),
  /** In the order the page shows them. */
  reviews: z.array(Review),
});
export type ReviewsOutput = z.infer<typeof ReviewsOutput>;
