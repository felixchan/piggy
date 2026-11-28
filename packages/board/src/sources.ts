import type { StorefrontCode } from "@piggy/core";
import { appStoreSearch, type SearchOutput } from "@piggy/tool-appstore-search";
import { appStoreSuggestions, type SuggestionsOutput } from "@piggy/tool-appstore-suggestions";
import { type WebSuggestionsOutput, webSuggestions } from "@piggy/tool-web-suggestions";

/**
 * The tools the board reads, one per source. Each is asked for a term in a
 * country and nothing more, so the tool's own defaults fill in the rest.
 *
 * `host` is the host each one reads, one query a run. The refresh's
 * estimate reads its pace from `@piggy/fetch`'s rate table; the gentle
 * fetch is what holds a run to it.
 */
export const sources = {
  store: { tool: appStoreSuggestions, host: "search.itunes.apple.com" },
  search: { tool: appStoreSearch, host: "itunes.apple.com" },
  web: { tool: webSuggestions, host: "suggestqueries.google.com" },
} as const;

export type SourceId = keyof typeof sources;
export const sourceIds = Object.keys(sources) as SourceId[];

/** What each source's run answers, typed by its own tool. */
export interface SourceOutputs {
  store: SuggestionsOutput;
  search: SearchOutput;
  web: WebSuggestionsOutput;
}

/** A cell of the board: one term in one country. */
export interface Place {
  term: string;
  country: StorefrontCode;
}

/** One question to one source: the run a refresh makes. */
export interface Ask extends Place {
  source: SourceId;
}

/** A term as cells compare it: trimmed and lower-cased, as `latestPerCell` matches it. */
export const termKey = (term: string): string => term.trim().toLowerCase();

export const placeKey = (place: { term: string; country: string }): string =>
  `${termKey(place.term)}\u0000${place.country}`;

/** The project's cells: each term in each country, term by term. */
export const placesOf = (context: {
  terms: readonly string[];
  countries: readonly StorefrontCode[];
}): Place[] =>
  context.terms.flatMap((term) => context.countries.map((country) => ({ term, country })));

/** The source a tool's runs feed, if any. */
export const sourceOf = (toolId: string): SourceId | undefined =>
  sourceIds.find((id) => sources[id].tool.id === toolId);

/** The input a refresh sends: the term and country, with the tool's own defaults. */
export const inputOf = (ask: Ask): unknown =>
  sources[ask.source].tool.input.parse({ term: ask.term, country: ask.country });
