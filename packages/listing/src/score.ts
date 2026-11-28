import { type BoardRow, termKey } from "@piggy/board";
import type { StorefrontCode } from "@piggy/core";
import { coverage } from "@piggy/tool-keyword-field";
import type { ListingFields } from "./fields.ts";

/**
 * The demand a listing is scored against: the project's terms, most wanted
 * first, and the term board's rows in the listing's countries.
 */
export interface Demand {
  terms: readonly string[];
  rows: readonly BoardRow[];
}

/** One term in one of the listing's countries, as the term board read it. */
export interface TermPlace {
  country: StorefrontCode;
  /** The term's position among the store's suggestions for it. */
  store: BoardRow["store"];
  crowding: BoardRow["crowding"];
}

export interface TermScore {
  term: string;
  /** Every word is now searched: in the name, the subtitle or the keywords. */
  covered: boolean;
  /** The words that are not, in the term's order. */
  missing: string[];
  /** The store suggests the term in at least one of the listing's countries. */
  demand: boolean;
  places: TermPlace[];
}

export interface Score {
  /** Uncovered terms with demand first; otherwise the project's order. */
  terms: TermScore[];
  covered: number;
}

const hasDemand = (place: TermPlace): boolean =>
  place.store.kind === "run" && place.store.value !== null;

/** Sort keys, compared first to last: uncovered before covered, demand before none. */
const rankOf = (score: TermScore): number[] => [Number(score.covered), Number(!score.demand)];

const byRank = (a: TermScore, b: TermScore): number => {
  const [x, y] = [rankOf(a), rankOf(b)];
  const at = x.findIndex((key, i) => key !== y[i]);
  return at === -1 ? 0 : (x[at] ?? 0) - (y[at] ?? 0);
};

/**
 * How the listing meets the demand: each of the project's terms, whether
 * the listing is found by it (the keyword field's `coverage` over the name, subtitle
 * and keywords), and the term board's store suggestion and crowding in each
 * of the listing's countries beside it.
 */
export const score = (fields: ListingFields, demand: Demand): Score => {
  const searched = { title: fields.name, subtitle: fields.subtitle, keywords: fields.keywords };
  const terms = coverage(searched, demand.terms).map(({ term, covered, missing }) => {
    const places = demand.rows
      .filter((row) => termKey(row.term) === termKey(term))
      .map((row) => ({ country: row.country, store: row.store, crowding: row.crowding }));
    return { term, covered, missing, demand: places.some(hasDemand), places };
  });
  return {
    terms: terms.toSorted(byRank),
    covered: terms.filter((t) => t.covered).length,
  };
};
