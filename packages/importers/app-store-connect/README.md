# @piggy/importer-app-store-connect

Source `app-store-connect`: Apple's own analytics for the app, into the
ledger's `store.*` facts. They are the store's half of the funnel, and
nothing in the app is needed to collect them. With the connection's vendor
number, it also reads Sales and Trends' Subscription Offer Redemption
report: each creator's code's redemptions (`store.code_redemptions`), which
the creators' check holds attribution to.

## What it reads

Apple's Analytics Reports api, through the connection's key, signed by the
connector's own `signToken`:

1. **The request.** Apple makes nothing until a report request exists. The
   importer keeps no state: each run lists the app's requests, and creates
   one `ONGOING` request (`POST /v1/analyticsReportRequests`) only when none
   is serving. A request Apple stopped for inactivity
   (`stoppedDueToInactivity`) doesn't count: Apple says to make a new one to
   resume. The run that makes a request logs `reports requested` and
   writes nothing, since the first day's data arrives a day or two later.
   Only an Admin key may make it (Apple's table of roles); if Apple refuses,
   the import fails with "App Store Connect refused to start the reports:
   make the request once with an Admin key."
2. **The request's reports,** found by name (`src/reports.ts`). Each
   report accepts a short list of names, matched without case: its page's
   title with its content level as a suffix (Apple's example: "App Store
   Discovery and Engagement Detailed"), and, where it differs, the name
   remembered from the api. When none matches, `ReportMissing` names what
   it looked for and every report name Apple listed, so the fix is one
   name added to the list.
3. **Each report's daily instances,** every one processed after the window
   opens, and **every segment** of each: a gzipped tab-separated file.
4. **Each file read by column name,** never by position. A column the
   importer needs and doesn't find is `ReportUnreadable`; an unknown column
   is ignored. Values are compared without case, as Apple's documentation
   says they may be.

## Sales and Trends: the Offer Redemption report (`src/sales.ts`)

- **The call:** `GET /v1/salesReports` with `filter[reportType]=SUBSCRIPTION_OFFER_CODE_REDEMPTION`,
  `filter[reportSubType]=SUMMARY`, `filter[frequency]=DAILY`,
  `filter[version]=1_0`, the vendor number and the day: one call a day of
  the window. Apple's "Download sales and trends reports" page lists that
  combination as the only one allowed for the report.
- **The columns,** Version 1_0 (App Store Connect Help, "Subscription Offer
  Redemption Report"): Date, App Name, App Apple ID, Subscription Name,
  Subscription Apple ID, Offer Reference Name, Offer Code (the custom code;
  blank for a one-time code), Territory (two letters) and Redemptions.
  Piggy keeps Redemptions by Offer Code (upper-case) and Territory; a
  blank code is nobody's and is skipped.
- **A day with no report answers 404,** read as no rows: Apple makes the
  report only on a day with "at least one redemption", and makes a day's
  report "generally by 8 a.m. Pacific Time" the next day. The days are read
  as Pacific (`store.code_redemptions`' zone), and the window rewrites the
  last 7 days each run, so a day read before its report was out is read
  again.
- **The date** is read as `2026-10-27` or `10/27/2026`: the page types the
  column only as Date.
- **Without a vendor number** Sales and Trends isn't asked, and the
  creators' check waits, saying so.
- **The recordings are shaped from that page, not recorded live.**

An instance can hold several days (its `Date` column says which), and a
later instance's rows for a day replace an earlier's ("Data Completeness
and Corrections"). So each day is taken from the latest instance that holds
it, and the window, the last 7 days again, rewrites the days that moved.

## The table

`src/reports.ts` is the whole mapping: each report, the rows each rule
counts, and the column it adds up. The dims each fact carries are the
metric registry's own, read from the columns in `dimColumns`:

| Report | Rows | Column | Metric |
|---|---|---|---|
| App Store Discovery and Engagement Standard | `Event` = Impression | `Counts` | `store.impressions` |
| | `Event` = Page view | `Counts` | `store.page_views` |
| App Store Downloads Standard (or App Downloads Standard) | `Download Type` = First-time Download | `Counts` | `store.downloads` |
| | `Download Type` = Redownload | `Counts` | `store.redownloads` |
| App Sessions Standard | every row | `Sessions` | `store.sessions` |
| | every row | `Unique Devices` | `store.active_devices` |
| App Store Installations and Deletions Standard (or App Store Installation and Deletion Standard) | `Event` = Delete | `Counts` | `store.deletions` |
| App Store Purchases Standard | every row | `Proceeds in USD` | `store.proceeds` |
| App Store Discovery and Engagement Detailed | `Event` = Page view, with a `Campaign` | `Counts` | `store.campaign_page_views` |
| App Store Downloads Detailed (or App Downloads Detailed) | `Download Type` = First-time Download, with a `Campaign` | `Counts` | `store.campaign_downloads` |

- `country` is `Territory`, lowercased; a territory not among core's
  storefronts keeps its code. `sourceType` is `Source Type` as Apple writes
  it. `campaign` is `Campaign`, on the two campaign metrics only; a row with
  no campaign isn't counted there.
- The device, the OS version and every other column are not kept. Rows
  that differ only in them add up.
- The totals come from the Standard reports. The Detailed reports hide
  small rows for privacy, so their campaign split is two metrics of its
  own, never mistaken for a total.

## Readiness

`ready` waits for the connection's app id: "This project has no App Store
id yet." Until then the source has no schedule, and Run now answers with
that sentence.

## Replay

`recordings` is a recorded world written from Apple's documentation: the
app's request, its creation, the reports, their instances and segments, and
the files in `fixtures/` (tab-separated text, gzipped as they are replayed).
The recorded app and request ids are those of the example on Apple's
"Request Reports" page. The documentation read doesn't show a segment's
address, so the recorded segments sit on a reserved test host.

## Later

**Backfill.** Apple keeps daily instances for 35 days. A
`ONE_TIME_SNAPSHOT` request, one a month, returns the history from January
2024. Tidewise has no history yet, so it isn't built. It would take a second
`accessType` beside `ONGOING` in `startReports`, a Run-once action that
makes the snapshot request and imports its instances over the whole range
in one window (`window` from the earliest instance's first `Date`), and a
note on the import of which request it read. Nothing else changes: the
reports, the table and the latest-instance rule are the same.
