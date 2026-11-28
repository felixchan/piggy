# @piggy/tool-appstore-reviews

The reviews an app's App Store page shows in one country. It reads the
store's own web page, `apps.apple.com/<cc>/app/id<appId>?see-all=reviews`
(Apple's public review feed comes back empty). The page
keeps its data in one JSON script, `serialized-server-data`. The reviews
are the shelf whose key is `allProductReviews`, found by that key wherever
its section is. A page without it is an `AppStoreReviewsError`. The
reviewer's name is never read.

The page answers a bare id with a 301 to the app's named address, and
`fetch` follows it. About ten reviews come back a page.

- `complaints(reviews)`: the one- and two-star reviews.
- `wishes(reviews)`: each sentence holding a phrase of `WISH_PHRASES`
  ("i wish", "doesn't", …), with its review. A review's title counts as
  its first sentence.
- `words(reviews)`: the words at least two reviews use, stopwords removed,
  counted by the reviews that use them, for one and two stars and for four
  and five apart.
- `mergeReviews(outputs)`: the distinct reviews across many runs, by id,
  the newest written first.
- `reviewsInputs(appIds, countries)`: the product a watch runs, the
  listing tool's own `appInputs`.
- `src/tables.ts`: the rating bands, the wish phrases and the stopwords,
  as data.
- `fixtures/reviews-uv-index-widget-us.json`: UV Index Widget - Worldwide
  in the US, recorded once (2026-10-30). Only the fields the parser reads
  are kept. One review named the developer by his first name; that name
  is replaced with `[name]`.

What it cannot see: only the reviews the page shows, which are not always
the newest; no reviewer; and a review's text can name people.
