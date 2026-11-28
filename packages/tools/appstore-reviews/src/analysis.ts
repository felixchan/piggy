import type { Review } from "./schema.ts";
import { type Band, RATING_BANDS, REPEATED_IN, STOPWORDS, WISH_PHRASES } from "./tables.ts";

/** What each reading needs of a review: only the fields it reads. */
type Rated = Pick<Review, "rating">;
type Written = Pick<Review, "title" | "body">;
type Dated = Pick<Review, "id" | "date">;

/** Curly apostrophes as straight ones, so "doesn’t" reads as "doesn't". */
const plain = (text: string) => text.replace(/[‘’]/g, "'");

/** The reviews whose stars fall in a band of `RATING_BANDS`. */
export const inBand = <R extends Rated>(reviews: readonly R[], band: Band): R[] => {
  const stars: readonly number[] = RATING_BANDS[band];
  return reviews.filter((review) => stars.includes(review.rating));
};

/** The one- and two-star reviews: what people dislike. */
export const complaints = <R extends Rated>(reviews: readonly R[]): R[] =>
  inBand(reviews, "complaints");

/** A review's sentences: its title, then its body cut at each sentence's end and each line. */
const sentences = (review: Written): string[] =>
  [review.title, ...review.body.split(/\n+|(?<=[.!?…])\s+/)]
    .map((sentence) => sentence.trim())
    .filter(Boolean);

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Each phrase, matched as whole words, in any case. */
const wishPatterns = WISH_PHRASES.map((phrase) => ({
  phrase,
  pattern: new RegExp(`(?<![\\p{L}\\p{N}'])${escaped(phrase)}(?![\\p{L}\\p{N}'])`, "iu"),
}));

/** One sentence saying what a reviewer wants, with the review it came from. */
export interface Wish<R> {
  sentence: string;
  /** The first phrase of `WISH_PHRASES` it holds. */
  phrase: string;
  review: R;
}

/** The sentences holding a wish phrase, review by review, in order. */
export const wishes = <R extends Written>(reviews: readonly R[]): Wish<R>[] =>
  reviews.flatMap((review) =>
    sentences(review).flatMap((sentence) => {
      const found = wishPatterns.find(({ pattern }) => pattern.test(plain(sentence)));
      return found ? [{ sentence, phrase: found.phrase, review }] : [];
    }),
  );

/** A review's distinct words, lower case, without the stopwords or a possessive "'s". */
const wordsOf = (review: Written): Set<string> =>
  new Set(
    (
      plain(`${review.title}\n${review.body}`)
        .toLowerCase()
        .match(/\p{L}[\p{L}']*/gu) ?? []
    )
      .map((word) => word.replace(/'s$|'+$/, ""))
      .filter((word) => !STOPWORDS.has(word)),
  );

/** A word the reviews repeat, and how many reviews use it. */
export interface WordCount {
  word: string;
  reviews: number;
}

/** The words in at least `REPEATED_IN` of the reviews, the most used first. */
export const repeatedWords = (reviews: readonly Written[]): WordCount[] => {
  const counts = new Map<string, number>();
  for (const review of reviews) {
    for (const word of wordsOf(review)) counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, count]) => count >= REPEATED_IN)
    .map(([word, count]) => ({ word, reviews: count }))
    .sort((a, b) => b.reviews - a.reviews || a.word.localeCompare(b.word));
};

const bands = Object.keys(RATING_BANDS) as Band[];

/** The repeated words of each band apart: the complaints' and the praise's. */
export const words = (reviews: readonly (Rated & Written)[]): Record<Band, WordCount[]> =>
  Object.fromEntries(bands.map((band) => [band, repeatedWords(inBand(reviews, band))])) as Record<
    Band,
    WordCount[]
  >;

/**
 * The distinct reviews across many runs, by id, newest first. Where a
 * review was edited between runs, the latest fetch's copy is kept.
 */
export const mergeReviews = <R extends Dated>(
  outputs: readonly { fetchedAt: string; reviews: readonly R[] }[],
): R[] => {
  const latestFirst = [...outputs].sort(
    (a, b) => Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt),
  );
  const byId = new Map<string, R>();
  for (const output of latestFirst) {
    for (const review of output.reviews) if (!byId.has(review.id)) byId.set(review.id, review);
  }
  return [...byId.values()].sort(
    (a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id),
  );
};
