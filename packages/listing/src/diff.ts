import { wordsOf } from "@piggy/tool-keyword-field";
import { type FieldId, fieldIds, type ListingFields, textOf } from "./fields.ts";
import { type Demand, score } from "./score.ts";

/** One field, from one version to the other. */
export interface FieldChange {
  field: FieldId;
  before: string;
  after: string;
  changed: boolean;
  /** Words the second has that the first does not, in its order. */
  added: string[];
  /** Words the first has that the second does not, in its order. */
  removed: string[];
}

/** How the score moved: terms covered before and after, and which changed side. */
export interface ScoreChange {
  before: number;
  after: number;
  of: number;
  /** Covered now, not before. */
  gained: string[];
  /** Covered before, not now. */
  lost: string[];
}

export interface ListingDiff {
  fields: FieldChange[];
  score: ScoreChange;
}

const missingFrom = (words: readonly string[], other: readonly string[]): string[] => {
  const there = new Set(other);
  return [...new Set(words)].filter((word) => !there.has(word));
};

const fieldChange = (a: ListingFields, b: ListingFields, field: FieldId): FieldChange => {
  const before = textOf(a, field);
  const after = textOf(b, field);
  const [was, is] = [wordsOf(before), wordsOf(after)];
  return {
    field,
    before,
    after,
    changed: before !== after,
    added: missingFrom(is, was),
    removed: missingFrom(was, is),
  };
};

const coveredTerms = (fields: ListingFields, demand: Demand): Set<string> =>
  new Set(
    score(fields, demand)
      .terms.filter((t) => t.covered)
      .map((t) => t.term),
  );

/** From `a` to `b`: field by field, with the score's change against the same demand. */
export const diff = (a: ListingFields, b: ListingFields, demand: Demand): ListingDiff => {
  const [before, after] = [coveredTerms(a, demand), coveredTerms(b, demand)];
  return {
    fields: fieldIds.map((field) => fieldChange(a, b, field)),
    score: {
      before: before.size,
      after: after.size,
      of: demand.terms.length,
      gained: demand.terms.filter((term) => after.has(term) && !before.has(term)),
      lost: demand.terms.filter((term) => before.has(term) && !after.has(term)),
    },
  };
};
