import type { ProjectContext } from "@piggy/core";
import { perMinuteOf } from "@piggy/fetch";
import { ageOf, ages, indexed, type Latest } from "./latest.ts";
import { type Ask, placeKey, placesOf, sourceIds, sources } from "./sources.ts";

const askKey = (ask: Ask) => `${ask.source}\u0000${placeKey(ask)}`;

/**
 * What a refresh asks: each source in each of the project's cells that has
 * no run, or only one older than `ages.refreshed`, and is not already being
 * asked (`asking`: the cells with a run queued or running).
 */
export const planRefresh = (
  context: ProjectContext,
  latest: Latest,
  asking: readonly Ask[],
  now: number = Date.now(),
): Ask[] => {
  const index = indexed(latest);
  const busy = new Set(asking.map(askKey));
  return placesOf(context)
    .flatMap((place) => sourceIds.map((source) => ({ source, ...place })))
    .filter((ask) => !busy.has(askKey(ask)))
    .filter((ask) => {
      const run = index[ask.source].get(placeKey(ask));
      return !run || ageOf(run, now) > ages.refreshed;
    });
};

/** What a refresh will make, said beforehand. */
export interface Estimate {
  runs: number;
  /** About how long the gentle fetch takes to ask them all, whole minutes, at least 1 when there are runs. */
  minutes: number;
}

/**
 * Each source reads its own host at the gentle fetch's pace for it, side by
 * side, so the refresh takes as long as its busiest source.
 */
export const estimate = (asks: readonly Ask[]): Estimate => ({
  runs: asks.length,
  minutes: Math.max(
    0,
    ...sourceIds.map((source) =>
      Math.ceil(
        asks.filter((ask) => ask.source === source).length / perMinuteOf(sources[source].host),
      ),
    ),
  ),
});
