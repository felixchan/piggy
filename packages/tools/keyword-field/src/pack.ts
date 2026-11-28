import { coverage } from "./coverage.ts";
import { KEYWORD_FIELD_LIMIT, KEYWORD_SEPARATOR, mustNotUse, neverWorthTheRoom } from "./rules.ts";
import type {
  ExcludedWord,
  ExclusionReason,
  KeywordFieldInput,
  KeywordFieldOutput,
} from "./schema.ts";
import { characters, singularOf, wordsOf } from "./words.ts";

/** What the packer knows as it walks: each set holds singulars. */
interface Packing {
  title: ReadonlySet<string>;
  subtitle: ReadonlySet<string>;
  neverWorth: ReadonlySet<string>;
  mustNotUse: ReadonlySet<string>;
  /** The field so far: each word by its singular, in order. */
  listed: Map<string, string>;
  length: number;
}

const singulars = (words: readonly string[]): Set<string> => new Set(words.map(singularOf));

/** The field's length once `word` is added to it. */
const lengthWith = (packing: Packing, word: string): number =>
  packing.length + (packing.listed.size > 0 ? KEYWORD_SEPARATOR.length : 0) + characters(word);

/**
 * Why a word stays out of the field: the first row that holds, in order.
 * A word none of them holds for goes in.
 */
const exclusions: readonly {
  reason: ExclusionReason;
  holds: (packing: Packing, word: string) => boolean;
}[] = [
  { reason: "title", holds: (p, word) => p.title.has(singularOf(word)) },
  { reason: "subtitle", holds: (p, word) => p.subtitle.has(singularOf(word)) },
  { reason: "never-worth", holds: (p, word) => p.neverWorth.has(singularOf(word)) },
  { reason: "must-not-use", holds: (p, word) => p.mustNotUse.has(singularOf(word)) },
  { reason: "listed", holds: (p, word) => p.listed.has(singularOf(word)) },
  { reason: "no-room", holds: (p, word) => lengthWith(p, word) > KEYWORD_FIELD_LIMIT },
];

/**
 * Fills the keyword field from the terms, in priority order. Each term's
 * words that are not yet searched go in, one by one; a word that does not
 * fit is passed over and the next one tried, so no room is wasted. Every
 * word is decided once, the first time a term brings it.
 */
export const pack = (input: KeywordFieldInput): KeywordFieldOutput => {
  const packing: Packing = {
    title: singulars(wordsOf(input.title)),
    subtitle: singulars(wordsOf(input.subtitle)),
    neverWorth: singulars([...neverWorthTheRoom, ...wordsOf(input.appName ?? "")]),
    mustNotUse: singulars([...mustNotUse.map((row) => row.word), ...input.exclude]),
    listed: new Map(),
    length: 0,
  };
  const decided = new Set<string>();
  const excluded: ExcludedWord[] = [];

  for (const word of input.terms.flatMap(wordsOf)) {
    if (decided.has(word)) continue;
    decided.add(word);
    const reason = exclusions.find((row) => row.holds(packing, word))?.reason;
    if (reason) {
      excluded.push({ word, reason });
    } else {
      packing.length = lengthWith(packing, word);
      packing.listed.set(singularOf(word), word);
    }
  }

  const words = [...packing.listed.values()];
  const field = words.join(KEYWORD_SEPARATOR);
  return {
    field,
    length: characters(field),
    included: words.map((word) => ({
      word,
      serves: input.terms.filter((term) =>
        wordsOf(term).some((w) => singularOf(w) === singularOf(word)),
      ),
    })),
    excluded,
    coverage: coverage(
      { title: input.title, subtitle: input.subtitle, keywords: field },
      input.terms,
    ),
  };
};
