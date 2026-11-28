import { awarenessDays } from "./awareness.ts";

/** The subjects every sky moment is about. A holiday is about none. */
export const SKY_TAGS = ["sun", "season"] as const;

/** Every subject the awareness table and the sky know, in order: what a form offers to tick. */
export const knownTags: readonly string[] = [
  ...new Set([...awarenessDays.flatMap((row) => row.tags), ...SKY_TAGS]),
].sort();
