# @piggy/links

A project's links to the App Store, as pure functions: each place that
points to the app (a city page, a video, a story, a post, the site's
button) gets its own campaign token, and App Store Connect counts page
views and first-time downloads by that token.

- **The record** (`link.ts`): where a link is placed (`linkChannels`, each
  with the word its tokens begin with), the campaign token's shape
  (`CampaignToken`, at most Apple's `CAMPAIGN_TOKEN_MAX`), and the bodies
  the api takes (`NewLink`, `LinkPatch`).
- **`campaignToken(channel, name, taken)`**: the channel's word from
  `linkChannels`, then the name's (`city-sydney`,
  `video-uv-myth-1`). Accents are dropped and every other run of signs is
  one hyphen, so a token is only `a–z`, `0–9` and single hyphens and never
  needs escaping. It is cut to Apple's 30 characters, never ending on a
  hyphen, and made unique among `taken` with a counter (`city-sydney-2`),
  cutting further to fit it. A link's token is made once and never
  changed, so a renamed link's counts stay whole.
- **`appStoreLink(appId, providerToken, campaign)`**: Apple's campaign
  link, `https://apps.apple.com/app/apple-store/id<appId>?pt=<provider>&ct=<campaign>&mt=8`
  ("Manage campaigns"). Before launch there is no app id or provider
  token: each is left out of the URL and named in `missing`.
- **`linkCounts(facts, campaigns)`**: each campaign's page views and
  first-time downloads over the facts given (`store.campaign_page_views`
  and `store.campaign_downloads`, `linkMetrics`), added up by the metric
  registry's own rule through `@piggy/metrics`' `total`, and the rate
  between them as a `Ratio`. A number the store didn't report is null,
  never 0: Apple shows a campaign's number only once it reaches five in
  the range.
