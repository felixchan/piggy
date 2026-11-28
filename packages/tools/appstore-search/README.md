# @piggy/tool-appstore-search

One term in one country through Apple's public search api
(`itunes.apple.com/search`, `entity=software`), ranked 1-based in the order
Apple returned.

- `crowding(output)`: of the top 10, how many have 1,000 or more ratings,
  and the median rating count.
- `compare(previous, current)`: each app's move in rank (up, down, same,
  new, gone), through core's `rankMoves`, as every ranked tool compares.
- `searchInputs(terms, countries)`: the product a watch runs.
- `fixtures/search-uv-index-us.json`: one real reply, recorded once
  (2026-10-30). Only the fields the parser reads are kept. The listings'
  descriptions, which held developers' contact emails, are left out.

What it cannot see: the public api returns no subtitle, and its order only
approximates the App Store's own ranking.
