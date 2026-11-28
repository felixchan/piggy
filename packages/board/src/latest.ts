import { Storefront } from "@piggy/core";
import type { z } from "zod";
import {
  type Ask,
  type Place,
  placeKey,
  placesOf,
  type SourceId,
  type SourceOutputs,
  sourceOf,
  sources,
} from "./sources.ts";

const DAY = 86_400_000;

/** How old a run may be before the board says so, and before a refresh asks again. */
export const ages = {
  /** Older than this, a cell shows its run's age. */
  shown: 7 * DAY,
  /** Older than this, a refresh asks again. */
  refreshed: DAY,
};

/** A run the board read: its id, and when it was queued (ISO). */
export interface RunRef {
  id: string;
  at: string;
}

/** A source's latest succeeded run in one cell, with its output. Its term and country are the output's. */
export interface LatestRun<O> extends RunRef {
  output: O;
}

/** For each source, its latest succeeded runs. */
export type Latest = { [S in SourceId]: readonly LatestRun<SourceOutputs[S]>[] };

/** A run as the database finds it in a cell (`latestPerCell`). */
export interface Found {
  toolId: string;
  term: string;
  country: string;
  id: string;
  at: string;
  output: unknown;
}

const runsOf = <S extends SourceId>(
  source: S,
  found: readonly Found[],
): LatestRun<SourceOutputs[S]>[] => {
  const { tool } = sources[source];
  const output = tool.output as z.ZodType<SourceOutputs[S]>;
  return found
    .filter((f) => f.toolId === tool.id)
    .flatMap((f) => {
      const read = output.safeParse(f.output);
      return read.success ? [{ id: f.id, at: f.at, output: read.data }] : [];
    });
};

/**
 * The succeeded runs found, by source, each output read by its own tool's
 * schema. A run of another tool, or one whose output no longer reads, is
 * left out.
 */
export const readLatest = (found: readonly Found[]): Latest => ({
  store: runsOf("store", found),
  search: runsOf("search", found),
  web: runsOf("web", found),
});

/** The runs found queued or running, as the asks they answer. */
export const readAsks = (found: readonly Found[]): Ask[] =>
  found.flatMap((f) => {
    const source = sourceOf(f.toolId);
    const country = Storefront.safeParse(f.country);
    return source && country.success ? [{ source, term: f.term, country: country.data }] : [];
  });

/** Each cell's newest run of one source, keyed by `placeKey`. */
export const byPlace = <O extends Place>(
  runs: readonly LatestRun<O>[],
): Map<string, LatestRun<O>> => {
  const newest = new Map<string, LatestRun<O>>();
  for (const run of runs) {
    const key = placeKey(run.output);
    const held = newest.get(key);
    if (!held || Date.parse(run.at) > Date.parse(held.at)) newest.set(key, run);
  }
  return newest;
};

/** For each source, its newest run in each cell. */
export type Indexed = { [S in SourceId]: Map<string, LatestRun<SourceOutputs[S]>> };

export const indexed = (latest: Latest): Indexed => ({
  store: byPlace(latest.store),
  search: byPlace(latest.search),
  web: byPlace(latest.web),
});

/** The project's cells, each with its newest run of `source`, where it has one. */
export const runsIn = <O>(
  context: Parameters<typeof placesOf>[0],
  index: Map<string, LatestRun<O>>,
): LatestRun<O>[] =>
  placesOf(context).flatMap((place) => {
    const run = index.get(placeKey(place));
    return run ? [run] : [];
  });

/** How long ago a run was queued, in milliseconds. */
export const ageOf = (run: RunRef, now: number): number => now - Date.parse(run.at);
