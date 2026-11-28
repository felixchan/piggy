import { Storefront } from "@piggy/core";
import { Suggestions, SuggestionTerm } from "@piggy/suggestions";
import { z } from "zod";

/**
 * The languages Google is asked in, sent as `hl`: one for each storefront's
 * own language. Adding one is a row.
 */
export const languages = [
  { code: "en", name: "English" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
] as const;

export type LanguageCode = (typeof languages)[number]["code"];

export const Language = z.enum(languages.map((l) => l.code) as [LanguageCode, ...LanguageCode[]]);

const byCode = Object.fromEntries(languages.map((l) => [l.code, l.name])) as Record<
  LanguageCode,
  string
>;

export const languageName = (code: LanguageCode): string => byCode[code];

export const WebSuggestionsInput = z.object({
  term: SuggestionTerm,
  /** A storefront's code, sent to Google as `gl`. */
  country: Storefront,
  language: Language.default("en"),
  /** Also ask the term with each letter, a to z: 27 queries in all. */
  expand: z.boolean().default(false),
});
export type WebSuggestionsInput = z.infer<typeof WebSuggestionsInput>;

/** The shared suggestions shape, and the language Google was asked in. */
export const WebSuggestionsOutput = Suggestions.extend({ language: Language });
export type WebSuggestionsOutput = z.infer<typeof WebSuggestionsOutput>;
