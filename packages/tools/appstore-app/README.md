# @piggy/tool-appstore-app

One app's listing in one country through Apple's public lookup api
(`itunes.apple.com/lookup`, `entity=software`). An app missing from a
storefront answers `resultCount: 0`; the output's `app` is then null.

- `growth(previous, current)`: between two runs of the same input, the
  ratings gained, the change in the average rating, the version shipped in
  between (from and to), and the whole days between the two updates.
- `appInputs(appIds, countries)`: the product a watch runs.
- `fixtures/lookup-uvlens-us.json`: one real reply, UVLens in the US,
  recorded once (2026-10-30). Only the fields the parser reads are kept.

What it cannot see: rating counts are per storefront, and Apple's lookup
returns no subtitle, no in-app purchases and no reviews.
