import { PLURAL_MIN_LENGTH, pluralEndings } from "./rules.ts";

/** A word: letters and digits, with an apostrophe inside ("women's"); or "&" on its own. */
const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|&/gu;

/** A text's words, lower-cased, in order. Spaces, commas and other marks only part them. */
export const wordsOf = (text: string): string[] =>
  Array.from(text.toLowerCase().replaceAll("’", "'").matchAll(WORD), (match) => match[0]);

/**
 * The form a word is listed under: its singular, by the plural table. Two
 * words with the same singular are the same word to the store.
 */
export const singularOf = (word: string): string => {
  if (word.length < PLURAL_MIN_LENGTH) return word;
  const row = pluralEndings.find(({ ending }) => word.endsWith(ending));
  return row ? word.slice(0, word.length - row.ending.length) + row.singular : word;
};

/** Length in characters: each counts one, whatever its bytes. */
export const characters = (text: string): number => [...text].length;
