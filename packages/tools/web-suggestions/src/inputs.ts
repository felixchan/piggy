import type { StorefrontCode } from "@piggy/core";
import type { LanguageCode, WebSuggestionsInput } from "./schema.ts";

/** Every term in every country, term by term, in one language: what a watch over a term list runs. */
export const webSuggestionsInputs = (
  terms: readonly string[],
  countries: readonly StorefrontCode[],
  { language = "en", expand = false }: { language?: LanguageCode; expand?: boolean } = {},
): WebSuggestionsInput[] =>
  terms.flatMap((term) => countries.map((country) => ({ term, country, language, expand })));
