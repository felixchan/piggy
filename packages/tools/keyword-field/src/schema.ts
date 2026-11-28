import { z } from "zod";
import { wordsOf } from "./words.ts";

/** A term people search: trimmed and lower-cased, as the store compares them. */
const Term = z.string().trim().toLowerCase().min(1).max(100);

export const KeywordFieldInput = z.object({
  title: z.string().trim().min(1).max(30),
  subtitle: z.string().trim().max(30).default(""),
  /** The terms worth being found for, the most wanted first. */
  terms: z.array(Term).min(1).max(100),
  /** The app's own name: never worth the room. */
  appName: z.string().trim().max(30).optional(),
  /** Extra words never to use, beyond the package's table: other apps' names, say. */
  exclude: z.array(Term.refine((word) => wordsOf(word)[0] === word, "one word each")).default([]),
});
export type KeywordFieldInput = z.infer<typeof KeywordFieldInput>;

/** Why a word of a term is not in the field, in the order the packer asks. */
export const exclusionReasons = [
  "title",
  "subtitle",
  "never-worth",
  "must-not-use",
  "listed",
  "no-room",
] as const;
export const ExclusionReason = z.enum(exclusionReasons);
export type ExclusionReason = z.infer<typeof ExclusionReason>;

export const IncludedWord = z.object({
  word: z.string(),
  /** Every term this word, or its plural, is part of. */
  serves: z.array(z.string()),
});
export type IncludedWord = z.infer<typeof IncludedWord>;

export const ExcludedWord = z.object({ word: z.string(), reason: ExclusionReason });
export type ExcludedWord = z.infer<typeof ExcludedWord>;

export const TermCoverage = z.object({
  term: z.string(),
  /** Every word of the term is searched: in the title, the subtitle or the field. */
  covered: z.boolean(),
  /** The term's words that are not, in its order; empty when covered. */
  missing: z.array(z.string()),
});
export type TermCoverage = z.infer<typeof TermCoverage>;

export const KeywordFieldOutput = z.object({
  /** The packed field, ready to paste. */
  field: z.string(),
  /** Its length in characters. */
  length: z.number().int().nonnegative(),
  /** The field's words, in its order. */
  included: z.array(IncludedWord),
  /** Each word of the terms left out, once, with the first reason that held. */
  excluded: z.array(ExcludedWord),
  /** Each term, in priority order. */
  coverage: z.array(TermCoverage),
});
export type KeywordFieldOutput = z.infer<typeof KeywordFieldOutput>;
