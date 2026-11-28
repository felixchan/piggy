import type { AppListing } from "./schema.ts";

/** What a reading needs of a run: only the fields it reads. */
type Listed = {
  app: Pick<AppListing, "rating" | "ratingCount" | "version" | "updatedAt"> | null;
};

const DAY_MS = 86_400_000;

/** How a listing moved between two runs of the same input. */
export interface Growth {
  /** Ratings gained since the previous run; negative if Apple's count fell. */
  ratingCount: number;
  /** The change in the average rating; null when either run had no rating. */
  rating: number | null;
  /** The version shipped in between; null when it is the same one. */
  version: { from: string; to: string } | null;
  /** Whole days between the previous run's update and this one's: 0 when it is the same update. */
  daysBetweenUpdates: number;
}

/** The listing's growth from `previous` to `current`; null when either run did not find the app. */
export const growth = (previous: Listed, current: Listed): Growth | null => {
  const before = previous.app;
  const now = current.app;
  if (!before || !now) return null;
  return {
    ratingCount: now.ratingCount - before.ratingCount,
    rating: before.rating === null || now.rating === null ? null : now.rating - before.rating,
    version: before.version === now.version ? null : { from: before.version, to: now.version },
    daysBetweenUpdates: Math.round(
      (Date.parse(now.updatedAt) - Date.parse(before.updatedAt)) / DAY_MS,
    ),
  };
};
