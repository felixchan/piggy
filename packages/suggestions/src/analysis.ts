import { type RankMove, rankMoves } from "@piggy/core";
import type { Suggestion, SuggestionQuery, Suggestions } from "./schema.ts";

/** What each reading needs of a run: only the fields it reads. */
type Asked = Pick<Suggestions, "term" | "queries">;

const letters = "abcdefghijklmnopqrstuvwxyz";

/** The term, then the term and a space and each letter, a to z: 27 queries. */
export const expandQueries = (term: string): string[] => [
  term,
  ...Array.from(letters, (letter) => `${term} ${letter}`),
];

/** What a run asks: the term alone, or with `expand` the 27 queries. */
export const queriesFor = (term: string, expand: boolean): string[] =>
  expand ? expandQueries(term) : [term];

/**
 * Asks each query in turn and positions what came back from 1, in the
 * service's order. One at a time, so the gentle fetch paces them.
 */
export const askEach = async (
  queries: readonly string[],
  suggest: (query: string) => Promise<readonly string[]>,
): Promise<SuggestionQuery[]> => {
  const asked: SuggestionQuery[] = [];
  for (const query of queries) {
    const terms = await suggest(query);
    asked.push({ query, suggestions: terms.map((term, index) => ({ position: index + 1, term })) });
  }
  return asked;
};

/** The term's own query's suggestions, in order. */
export const ownSuggestions = (output: Asked): readonly Suggestion[] =>
  output.queries.find((q) => q.query === output.term)?.suggestions ?? [];

/** One distinct suggestion across every query of a run. */
export interface Collected {
  /** 1-based, in the collected order. */
  rank: number;
  term: string;
  /** How many of the run's queries surfaced it. */
  surfacedBy: number;
  /** Its best position in any of them. */
  bestPosition: number;
}

/**
 * The distinct suggestions of a run, ranked by how many queries surfaced
 * each, then by its best position; ties keep the order first seen.
 */
export const collect = (output: Asked): Collected[] => {
  const seen = new Map<string, { surfacedBy: number; bestPosition: number }>();
  for (const { suggestions } of output.queries) {
    for (const { term, position } of suggestions) {
      const entry = seen.get(term) ?? { surfacedBy: 0, bestPosition: position };
      seen.set(term, {
        surfacedBy: entry.surfacedBy + 1,
        bestPosition: Math.min(entry.bestPosition, position),
      });
    }
  }
  return [...seen]
    .map(([term, entry]) => ({ term, ...entry }))
    .sort((a, b) => b.surfacedBy - a.surfacedBy || a.bestPosition - b.bestPosition)
    .map((entry, index) => ({ rank: index + 1, ...entry }));
};

/** Where the term itself sits among its own query's suggestions; null when it is absent. */
export const selfRank = (output: Asked): number | null =>
  ownSuggestions(output).find((s) => s.term === output.term)?.position ?? null;

/**
 * Each of the term's own suggestions' moves from `previous` to `current`,
 * keyed by the suggestion's text.
 */
export const compare = (previous: Asked, current: Asked): RankMove<string>[] => {
  const ranked = (output: Asked) =>
    ownSuggestions(output).map((s) => ({ key: s.term, rank: s.position }));
  return rankMoves(ranked(previous), ranked(current));
};

/**
 * The distinct suggestions both runs surfaced, in `one`'s collected order:
 * what two sources, or two countries, suggest alike.
 */
export const shared = (one: Asked, other: Asked): string[] => {
  const theirs = new Set(collect(other).map((c) => c.term));
  return collect(one)
    .map((c) => c.term)
    .filter((term) => theirs.has(term));
};
