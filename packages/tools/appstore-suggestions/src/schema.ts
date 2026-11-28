import { Storefront } from "@piggy/core";
import { Suggestions, SuggestionTerm } from "@piggy/suggestions";
import { z } from "zod";

export const SuggestionsInput = z.object({
  term: SuggestionTerm,
  country: Storefront,
  /** Also ask the term with each letter, a to z: 27 queries in all. */
  expand: z.boolean().default(false),
});
export type SuggestionsInput = z.infer<typeof SuggestionsInput>;

export const SuggestionsOutput = Suggestions;
export type SuggestionsOutput = Suggestions;
