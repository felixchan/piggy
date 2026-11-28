import type { StorefrontCode } from "@piggy/core";
import type { SearchInput } from "./schema.ts";

/** Every term in every country, term by term: what a watch over a term list runs. */
export const searchInputs = (
  terms: readonly string[],
  countries: readonly StorefrontCode[],
  limit = 50,
): SearchInput[] => terms.flatMap((term) => countries.map((country) => ({ term, country, limit })));
