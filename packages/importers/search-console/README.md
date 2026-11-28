# @piggy/importer-search-console

Source `search-console`: Google Search Console's Search Analytics, into the
ledger's `web.*` facts. For each page of the project's site, how often
Google showed it in its results, how often it was clicked, and at what
average position, by day and country; and the same by search query. For
Tidewise, these are the city pages' measure.

## What it reads

`POST https://www.googleapis.com/webmasters/v3/sites/{siteUrl}/searchAnalytics/query`
(Google's "Search Analytics: query" reference), with the connection's
`siteUrl` URL-encoded (`sc-domain%3Aexample.com`, or
`https%3A%2F%2Fexample.com%2F` for a URL prefix).

- **Authorized** by the service account's access token, from the
  connector's own `grantToken` (scope `webmasters.readonly`), once per
  import. There is no second copy of the grant here.
- **The body:** `startDate` and `endDate` (the window, both included, in
  Pacific Time as Google reads them), `dimensions`, `type: "web"`,
  `dataState: "final"`, `rowLimit: 25000` (the most Google allows) and
  `startRow`.
- **Paging:** it asks again from where the last page ended, until a page
  comes back with no rows. Google answers a `startRow` past its last row
  with "zero rows", and promises nothing about a page shorter than the
  limit, so the empty page is the end. That costs one extra call per
  question.
- **Each row:** `keys`, in the order of the dimensions, then `clicks`,
  `impressions` and `position` (an average). `ctr` is clicks over
  impressions and isn't kept: it is a function of the other two.
- **Errors:** a refused grant or query is `SearchConsoleRefused`, in
  Google's own words (the connector's `messageOf`). A reply or a row that
  isn't the reference's (a missing field, keys that don't fit the
  dimensions, a day outside the window) is `SearchAnalyticsResponseError`,
  and the import fails rather than write a wrong fact.

## The table

`src/questions.ts` is the whole mapping. Each question is grouped by
`date`, a dimension of its own, and `country`:

| Question | Dimensions | `impressions` | `clicks` | `position` |
|---|---|---|---|---|
| pages | `date`, `page`, `country` | `web.impressions` | `web.clicks` | `web.position` |
| queries | `date`, `query`, `country` | `web.query_impressions` | `web.query_clicks` | `web.query_position` |

- **Position is an average.** Its registry row weighs it by the
  impressions of the same day and dims (`addsUp: { weightedBy }`), so a
  week's position is never a sum or the last day's.
- **Google withholds rare queries,** so the queries never add up to the
  totals. They are metrics of their own, and their description says so.
- **Countries** come as ISO 3166-1 alpha-3 (`usa`, `aus`). Core's
  storefront table carries each storefront's code, and `countryOfAlpha3`
  maps it (`usa` → `us`). A country outside the table keeps its code as
  Google wrote it (`bra`).

## The window

The last 10 days, again (`lastDays(10)`). Search Console's latest days are
incomplete, and `final` leaves them out until they settle; each day an
import comes back to them. An import replaces each (source, metric, day)
it writes, so a row Google later drops (under its privacy threshold)
leaves the ledger, and a day Google hasn't delivered yet keeps what it had.

## Readiness

`ready` is `true` once the connection names a property (`siteUrl`), and
otherwise says "This project has no Search Console property yet."

## Replay

`recordings` is the grant and each page of each question, written by hand
from Google's reference, on `RECORDED_SITE` (`sc-domain:example.com`) over
`RECORDED_WINDOW` (October 20–29, 2026): the totals on two pages of rows
and the queries on one, each followed by its empty page. Every question
goes to one address, so each page's recording names what its POST body
asks (`sent`: its dimensions and `startRow`).
