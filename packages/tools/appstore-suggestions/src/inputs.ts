import type { StorefrontCode } from "@piggy/core";
import type { SuggestionsInput } from "./schema.ts";

/** Every term in every country, term by term: what a watch over a term list runs. */
export const suggestionsInputs = (
  terms: readonly string[],
  countries: readonly StorefrontCode[],
  expand = false,
): SuggestionsInput[] =>
  terms.flatMap((term) => countries.map((country) => ({ term, country, expand })));
