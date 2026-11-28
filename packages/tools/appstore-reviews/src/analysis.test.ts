import { describe, expect, it } from "vitest";
import { complaints, mergeReviews, repeatedWords, wishes, words } from "./analysis.ts";
import type { Review } from "./schema.ts";

const review = (
  id: string,
  rating: number,
  title: string,
  body: string,
  date = "2026-10-01T00:00:00Z",
): Review => ({
  id,
  rating,
  title,
  body,
  date,
});

describe("complaints", () => {
  it("are the one- and two-star reviews, in order", () => {
    const reviews = [1, 2, 3, 4, 5, 2].map((stars, i) => review(String(i), stars, "", ""));
    expect(complaints(reviews).map((r) => r.id)).toEqual(["0", "1", "5"]);
  });
});

describe("wishes", () => {
  it("are the sentences holding a phrase of the table, title first", () => {
    const one = review(
      "1",
      4,
      "Missing a dark mode",
      "Great app. I wish it had a widget! It works well.\nPlease add Apple Watch support",
    );
    expect(wishes([one])).toEqual([
      { sentence: "Missing a dark mode", phrase: "missing", review: one },
      { sentence: "I wish it had a widget!", phrase: "i wish", review: one },
      { sentence: "Please add Apple Watch support", phrase: "please add", review: one },
    ]);
  });

  it("read curly apostrophes and any case", () => {
    const one = review("1", 2, "", "The widget DOESN’T update. It can’t find me.");
    expect(wishes([one]).map((w) => w.phrase)).toEqual(["doesn't", "can't"]);
  });

  it("match whole words only", () => {
    // "dismissing" holds "missing"; "needs another" holds "needs a"; "swish it" holds "wish it".
    const one = review("1", 3, "", "Dismissing it. It needs another look. A swish it makes.");
    expect(wishes([one])).toEqual([]);
  });

  it("take each sentence once, by the table's first phrase", () => {
    const one = review("1", 3, "", "I wish it would be nice.");
    expect(wishes([one])).toEqual([
      { sentence: "I wish it would be nice.", phrase: "i wish", review: one },
    ]);
  });
});

describe("repeatedWords", () => {
  it("count the reviews that use each word, without stopwords, the most used first", () => {
    // "widget" is in all three reviews (twice in the first, counted once); "accurate" in two;
    // "sunscreen" in one only, so it is not repeated. "The", "is", "app" are stopwords.
    const reviews = [
      review("1", 1, "Widget", "The widget is not accurate."),
      review("2", 2, "", "Widget's colours are off, never accurate."),
      review("3", 1, "", "The app's widget forgot my sunscreen."),
    ];
    expect(repeatedWords(reviews)).toEqual([
      { word: "widget", reviews: 3 },
      { word: "accurate", reviews: 2 },
    ]);
  });
});

describe("words", () => {
  it("gives the complaints' and the praise's words apart, and leaves three stars out", () => {
    const reviews = [
      review("1", 1, "", "Crashes daily."),
      review("2", 2, "", "Crashes again."),
      review("3", 3, "", "Crashes, and lovely."),
      review("4", 4, "", "Lovely widget."),
      review("5", 5, "", "Lovely colours."),
    ];
    expect(words(reviews)).toEqual({
      complaints: [{ word: "crashes", reviews: 2 }],
      praise: [{ word: "lovely", reviews: 2 }],
    });
  });
});

describe("mergeReviews", () => {
  it("are the distinct reviews across runs, by id, the newest written first", () => {
    const a = review("a", 5, "A", "", "2026-10-01T00:00:00Z");
    const b = review("b", 2, "B", "", "2026-10-03T00:00:00Z");
    const c = review("c", 4, "C", "", "2026-10-02T00:00:00Z");
    const merged = mergeReviews([
      { fetchedAt: "2026-10-04T12:00:00Z", reviews: [b, c] },
      { fetchedAt: "2026-10-02T12:00:00Z", reviews: [a, c] },
    ]);
    expect(merged.map((r) => r.id)).toEqual(["b", "c", "a"]);
  });

  it("keep the latest fetch's copy of an edited review", () => {
    const before = review("a", 2, "Broken", "", "2026-10-01T00:00:00Z");
    const after = review("a", 5, "Fixed", "", "2026-10-05T00:00:00Z");
    const merged = mergeReviews([
      { fetchedAt: "2026-10-02T12:00:00Z", reviews: [before] },
      { fetchedAt: "2026-10-06T12:00:00Z", reviews: [after] },
    ]);
    expect(merged).toEqual([after]);
  });

  it("are empty from no runs", () => {
    expect(mergeReviews([])).toEqual([]);
  });
});
