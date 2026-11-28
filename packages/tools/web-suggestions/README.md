# @piggy/tool-web-suggestions

What Google suggests as people type one term, in one country and language,
in Google's order. It is the web side of the demand the store's suggestions
show: a term both suggest is a want people carry in both places.

- The endpoint is unofficial and widely used:
  `suggestqueries.google.com/complete/search?client=firefox`, with the
  country as `gl` and the language as `hl`. The body is JSON,
  `[query, [suggestion, …], [], { … }]`, decoded in the character set its
  headers name.
- **The answer leans to where the request comes from.** From Missouri,
  "uv index" suggests "uv index today st louis", in Australia and New
  Zealand too. Every suggestion is kept as it came.
- `expand`: also ask `term + " " + letter` for a to z, 27 queries in all.
- The output is `@piggy/suggestions`'s `Suggestions` plus `language`, and
  its analysis (`collect`, `selfRank`, `compare`, `shared`) lives there.
- `languages`: the table of languages asked in; adding one is a row.
- `webSuggestionsInputs(terms, countries, { language, expand })`: the
  product a watch runs.
- `fixtures/complete-uv-index-us.json`: one real reply, "uv index" in the
  US, recorded once (2026-10-30).
