# @piggy/tool-appstore-suggestions

What the App Store suggests as people type one term in one country, in the
store's order. The store's suggestions come from what people type, the most
common first, so a term that shows up there is a term people search.

- The endpoint is the store's own and unofficial:
  `search.itunes.apple.com/WebObjects/MZSearchHints.woa/wa/hints`, with the
  storefront as Apple's id in `X-Apple-Store-Front` (core's storefront
  table). The body is an XML property list, read with `plist` in the worker
  only.
- `expand`: also ask `term + " " + letter` for a to z, 27 queries in all,
  for the long tail.
- The output is `@piggy/suggestions`'s `Suggestions`. The term rule
  (`SuggestionTerm`), the asking loop (`queriesFor`, `askEach`) and the
  analysis (`collect`, `selfRank`, `compare`, `shared`) live there, shared
  with `web-suggestions`.
- `suggestionsInputs(terms, countries, expand)`: the product a watch runs.
- `fixtures/hints-uv-us.json` and `fixtures/hints-uv-index-us.json`: two
  real replies, each recorded once (2026-10-30), at the query they answered.
