import { Storefront } from "@piggy/core";
import { z } from "zod";

/** A term as a suggestions tool asks it: trimmed, lower-cased, 1 to 100 characters. */
export const SuggestionTerm = z.string().trim().toLowerCase().min(1).max(100);

export const Suggestion = z.object({
  /** 1-based, in the order the service returned. */
  position: z.number().int().positive(),
  term: z.string(),
});
export type Suggestion = z.infer<typeof Suggestion>;

/** One query asked, and what came back for it. */
export const SuggestionQuery = z.object({
  query: z.string(),
  suggestions: z.array(Suggestion),
});
export type SuggestionQuery = z.infer<typeof SuggestionQuery>;

/**
 * What a suggestions tool read for one term in one country: the term's own
 * query first, then any more it asked.
 */
export const Suggestions = z.object({
  term: z.string(),
  country: Storefront,
  fetchedAt: z.iso.datetime(),
  queries: z.array(SuggestionQuery).min(1),
});
export type Suggestions = z.infer<typeof Suggestions>;
