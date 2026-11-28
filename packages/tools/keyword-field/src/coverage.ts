import { neverWorthTheRoom } from "./rules.ts";
import type { TermCoverage } from "./schema.ts";
import { singularOf, wordsOf } from "./words.ts";

/** The three places the store searches a listing's words. */
export interface SearchedText {
  title: string;
  subtitle: string;
  /** The keyword field, as pasted. */
  keywords: string;
}

const ignored = new Set(neverWorthTheRoom.map(singularOf));

/**
 * Each term, and whether the listing is now found by it. Words combine
 * across the three places, so a term is covered when each of its words is
 * in one of them, a plural matching its singular. Words never worth the
 * room are not counted.
 */
export const coverage = (listing: SearchedText, terms: readonly string[]): TermCoverage[] => {
  const searched = new Set(
    wordsOf(`${listing.title} ${listing.subtitle} ${listing.keywords}`).map(singularOf),
  );
  return terms.map((term) => {
    const missing = wordsOf(term).filter(
      (word) => !ignored.has(singularOf(word)) && !searched.has(singularOf(word)),
    );
    return { term, covered: missing.length === 0, missing };
  });
};
