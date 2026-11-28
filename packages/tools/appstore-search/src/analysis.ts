import { type RankMove, rankMoves } from "@piggy/core";
import type { SearchApp } from "./schema.ts";

/** What each reading needs of a run: only the fields it reads. */
type Ranked = { apps: readonly Pick<SearchApp, "appId" | "rank" | "name">[] };
type Rated = { apps: readonly Pick<SearchApp, "ratingCount">[] };

/** How crowded a term is, read from the top of its results. */
export interface Crowding {
  /** How many apps were looked at: the top ten, or fewer if fewer came back. */
  top: number;
  /** The rating count that marks an established app. */
  threshold: number;
  /** Of the top, how many have at least `threshold` ratings. */
  established: number;
  /** The median rating count of the top; null when nothing came back. */
  medianRatingCount: number | null;
}

const median = (values: readonly number[]): number | null => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length === 0) return null;
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
};

export const crowding = (output: Rated, { top = 10, threshold = 1000 } = {}): Crowding => {
  const counts = output.apps.slice(0, top).map((app) => app.ratingCount);
  return {
    top: counts.length,
    threshold,
    established: counts.filter((count) => count >= threshold).length,
    medianRatingCount: median(counts),
  };
};

/** One app's move in rank between two runs of the same search: core's `RankMove`, by app. */
export interface AppMove extends Omit<RankMove<number>, "key"> {
  appId: number;
  name: string;
}

const ranked = (run: Ranked) => run.apps.map((app) => ({ key: app.appId, rank: app.rank }));

/**
 * Each app's move in rank from `previous` to `current`, through core's
 * `rankMoves`: the apps of `current` in their order, then the ones that have
 * gone, in their old order.
 */
export const compare = (previous: Ranked, current: Ranked): AppMove[] => {
  const names = new Map([...previous.apps, ...current.apps].map((app) => [app.appId, app.name]));
  return rankMoves(ranked(previous), ranked(current)).map(({ key, ...move }) => ({
    appId: key,
    name: names.get(key) ?? "",
    ...move,
  }));
};
