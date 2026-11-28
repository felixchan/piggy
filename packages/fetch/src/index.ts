import type { Recording } from "@piggy/core";
import { z } from "zod";
import { gentleFetch } from "./gentle.ts";
import { rates } from "./rates.ts";
import { replayFetch } from "./replay.ts";

export { TokenBucket } from "./bucket.ts";
export { gentleFetch, retryAfterOf, TooManyRedirects } from "./gentle.ts";
export { limitOf, type PathLimit, perMinuteOf, type Rates, rates } from "./rates.ts";
export { replayFetch } from "./replay.ts";

/** Anything that carries recorded replies: a tool, or a connector. */
export interface RecordingSource {
  recordings?: () => Promise<readonly Recording[]>;
}

const recordingsOf = async (sources: readonly RecordingSource[]) =>
  (await Promise.all(sources.map((source) => source.recordings?.() ?? []))).flat();

/**
 * The fetch every outside call is given, chosen by `PIGGY_FETCH`: the
 * network, or the sources' recordings. Both go through the gentle fetch.
 */
export const fetches = {
  live: async () => gentleFetch(globalThis.fetch, rates),
  fixtures: async (sources: readonly RecordingSource[]) =>
    gentleFetch(replayFetch(await recordingsOf(sources)), rates),
} satisfies Record<string, (sources: readonly RecordingSource[]) => Promise<typeof fetch>>;

export const FetchMode = z.enum(Object.keys(fetches) as [keyof typeof fetches]);
export type FetchMode = keyof typeof fetches;
