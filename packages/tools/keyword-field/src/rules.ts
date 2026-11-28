/**
 * The store's rules for the keyword field, as the craft knows them. Each is
 * data: a rule changes by a row here, never by a branch in the packer.
 */

/** The field's length, in characters, commas included. */
export const KEYWORD_FIELD_LIMIT = 100;

/** Between two words: a comma, and no space after it. */
export const KEYWORD_SEPARATOR = ",";

/**
 * Words never worth the room. The app's own name joins them on each run.
 * They are also never counted as missing from a term: they are not what a
 * term is found by.
 */
export const neverWorthTheRoom: readonly string[] = [
  "app",
  "the",
  "and",
  "for",
  "with",
  "of",
  "a",
  "an",
  "&",
];

/**
 * Words the listing must not use, with why. Other apps' names are the other
 * half of this rule; they belong to each project (its competitors), so a run
 * adds them through its `exclude`.
 */
export const mustNotUse: readonly { word: string; why: string }[] = [
  { word: "free", why: "the word free goes nowhere in a listing" },
];

/**
 * How a plural reads back to its singular, so a word is listed once: the
 * first row whose ending the word has, in order. A row that gives back its
 * own ending keeps the word as it is ("glass", "status", "analysis").
 */
export const pluralEndings: readonly { ending: string; singular: string }[] = [
  { ending: "'s", singular: "" },
  { ending: "ies", singular: "y" },
  { ending: "sses", singular: "ss" },
  { ending: "shes", singular: "sh" },
  { ending: "ches", singular: "ch" },
  { ending: "xes", singular: "x" },
  { ending: "ss", singular: "ss" },
  { ending: "us", singular: "us" },
  { ending: "is", singular: "is" },
  { ending: "s", singular: "" },
];

/** A word shorter than this is never read as a plural ("gps", "bus", "uvs" stay). */
export const PLURAL_MIN_LENGTH = 4;
