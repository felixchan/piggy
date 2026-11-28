import type { Competitor } from "@piggy/core";
import { KEYWORD_SEPARATOR, mustNotUse, singularOf, wordsOf } from "@piggy/tool-keyword-field";
import {
  type FieldId,
  fieldIds,
  fieldTable,
  type Kind,
  type ListingFields,
  lengthOf,
  textOf,
  textsOf,
  type Unit,
} from "./fields.ts";

/** Something wrong with one field. A finding is said, never silently fixed. */
export type Finding = { field: FieldId } & (
  | { kind: "over"; length: number; max: number; unit: Unit }
  | { kind: "under"; length: number; min: number; unit: Unit }
  /** One of the keyword field's must-not-use words (`mustNotUse`), with why. */
  | { kind: "must-not-use"; word: string; why: string }
  /** A competitor's name: Apple refuses other apps' names in the metadata. */
  | { kind: "competitor"; name: string }
  /** The keyword field has a space after a comma, which spends the room for nothing. */
  | { kind: "space-after-comma" }
  /** A keyword of two characters or fewer: Apple asks that each be longer. */
  | { kind: "short-keyword"; keyword: string; min: number }
);

/** What the check reads beyond the fields: the project's competitors, by name. */
export interface CheckContext {
  competitors: readonly Pick<Competitor, "name">[];
}

/** Apple: "One or more keywords (each greater than two characters)". */
export const KEYWORD_MIN_LENGTH = 3;

const keywordsOf = (field: string): string[] =>
  field
    .split(KEYWORD_SEPARATOR)
    .map((keyword) => keyword.trim())
    .filter(Boolean);

/** Whether `phrase`'s words come, in order and together, among `words`. */
const containsPhrase = (words: readonly string[], phrase: readonly string[]): boolean =>
  phrase.length > 0 &&
  words.some((_, start) => phrase.every((word, i) => words[start + i] === word));

type Rule = (fields: ListingFields, id: FieldId, context: CheckContext) => Finding[];

/** The length against the field's limit, in its unit. */
const length: Rule = (fields, field) => {
  const { limit } = fieldTable[field];
  const counted = lengthOf(fields, field);
  if (!limit || counted === null) return [];
  if (counted > limit.max) {
    return [{ field, kind: "over", length: counted, max: limit.max, unit: limit.unit }];
  }
  if ("min" in limit && counted < limit.min) {
    return [{ field, kind: "under", length: counted, min: limit.min, unit: limit.unit }];
  }
  return [];
};

/** Every must-not-use word the field has, a plural matching its singular. */
const notUsed: Rule = (fields, field) => {
  const used = new Set(textsOf(fields, field).flatMap(wordsOf).map(singularOf));
  return mustNotUse
    .filter((row) => used.has(singularOf(row.word)))
    .map((row) => ({ field, kind: "must-not-use", word: row.word, why: row.why }));
};

/** Every competitor whose whole name the field holds, its words together and in order. */
const competitors: Rule = (fields, field, context) => {
  const texts = textsOf(fields, field).map(wordsOf);
  return context.competitors
    .filter(({ name }) => texts.some((words) => containsPhrase(words, wordsOf(name))))
    .map(({ name }) => ({ field, kind: "competitor", name }));
};

const spacing: Rule = (fields, field) =>
  textOf(fields, field).includes(`${KEYWORD_SEPARATOR} `)
    ? [{ field, kind: "space-after-comma" }]
    : [];

const shortKeywords: Rule = (fields, field) =>
  keywordsOf(textOf(fields, field))
    .filter((keyword) => [...keyword].length < KEYWORD_MIN_LENGTH)
    .map((keyword) => ({ field, kind: "short-keyword", keyword, min: KEYWORD_MIN_LENGTH }));

/** Every field is checked by these. */
const everyField: readonly Rule[] = [length, notUsed, competitors];

/** And each kind by its own. */
const byKind: Record<Kind, readonly Rule[]> = {
  text: [],
  keywords: [spacing, shortKeywords],
  lines: [],
};

/**
 * Each field's findings, field by field: its length against its limit, the
 * words it must not use, other apps' names, and its kind's own rules.
 */
export const check = (fields: ListingFields, context: CheckContext): Finding[] =>
  fieldIds.flatMap((id) =>
    [...everyField, ...byKind[fieldTable[id].kind]].flatMap((rule) => rule(fields, id, context)),
  );
