# @piggy/listing

A project's App Store page, held as data. It is pure: no I/O. The api
stores the versions; the console calls these functions on what it shows.

- `listing.ts`: the record. Where a version stands (`listingStates`:
  `draft`, `submitted`, `live`, `retired`; at most one `live`), a
  localization's code (`Locale`), the countries it is scored in until they
  are ticked (`regionOf`: the locale's own region when Piggy knows that
  storefront, else none), and the bodies the api takes (`NewListing`,
  `ListingPatch`, `VersionStatePatch`). It is also `@piggy/listing/record`,
  which loads nothing else of the package, so `@piggy/db` keeps the states
  without the board, the fetch or the tools.
- `fields.ts`: the field table. Each field's kind (a text, the keyword
  field, or a list of one-line captions), its limit and the unit Apple
  counts it in, and the Apple page that states it. `ListingFields` is the
  schema the table builds, which every saved version is validated by. A
  length is a finding, never a refusal. `appStoreConnectOrder` is the order
  of App Store Connect's own pages.
- `check(fields, { competitors })`: each field's findings. Its length
  against its limit; the must-not-use words (`mustNotUse`, imported
  from `@piggy/tool-keyword-field`); a competitor's whole name, its words
  together and in order; and the keyword field's own rules (no space after
  a comma, no keyword under three characters). The rules are two tables:
  those every field keeps, and those of each kind.
- `score(fields, { terms, rows })`: each of the project's terms, whether the
  listing is found by it (`coverage` over the name, subtitle and
  keywords) and which words are missing, with the term board's store
  suggestion and crowding in each of the listing's countries beside it
  (`@piggy/board`'s rows). Uncovered terms with demand come first; demand
  is the store suggesting the term in one of those countries.
- `diff(a, b, demand)`: field by field, the words that came and went, and
  the score's change (terms gained and lost).
- `exportText(fields)`: plain text, ready to paste into App Store Connect.

The limits, as Apple's pages state them (read 2026-10-30): the name is 2 to
30 characters, the subtitle 30, promotional text 170, the description and
What's New 4,000 each, and the keyword field "up to 100 bytes of content",
"each greater than two characters", and "Names of other apps or companies
aren't allowed". The rule of no space after a comma is the craft's, not a
line on Apple's pages.

## Later

- **Pushing a listing into App Store Connect.** It waits for the owner's App Store
  Connect key and an app record. It would take: the API key's
  `appInfoLocalizations` (name, subtitle) and
  `appStoreVersionLocalizations` (promotional text, description,
  keywords, what's new) per locale, written from the live-to-be version;
  the version record it belongs to; and a read back to confirm. None is
  built.
- **Reading Apple's own tests.** Product page optimization splits a
  version's page between treatments; a custom product page is a variant
  page tied to a campaign link. Either is the controlled answer that
  Changes' before-and-after is not, and Piggy should prefer it once Tidewise
  is in the store. What the App Store Connect api's pages say (read
  2026-10-30, "App Store version experiments" and "App Custom Product
  Pages"):
  - Experiments: `GET /v1/appStoreVersions/{id}/appStoreVersionExperimentsV2`
    lists a version's experiments; `GET /v2/appStoreVersionExperiments/{id}`
    reads one; `…/{id}/appStoreVersionExperimentTreatments` lists its
    treatments; `POST`, `PATCH` (name, started state, the traffic's
    proportion) and `DELETE` (before it starts) manage them. The v1 paths
    remain beside them.
  - Custom product pages: `GET /v1/apps/{id}/appCustomProductPages` lists
    an app's pages; `GET /v1/appCustomProductPages/{id}` reads one;
    `…/{id}/appCustomProductPageVersions` lists its versions; `POST`,
    `PATCH` (name, visibility) and `DELETE` manage them.
  - **Results are not on either page.** Neither names an endpoint, a field
    or an object for a test's impressions, conversion or winner; they
    manage the tests and their treatments, nothing more. Where the results
    are (App Store Connect's own screens only, or the Analytics Reports
    Piggy already imports, broken out by page) is unread: the next step is
    the Analytics Reports' report list, not these pages.
  - **The key's role** is not on either page. Piggy's key has the Sales
    role, which reads reports and changes nothing; whether it may read
    these metadata endpoints is unknown until their own pages are read or
    a call is tried.

  Reading them would take: the version's experiments and their treatments
  (to name each arm and its days), the app's custom product pages and
  their links, and, wherever Apple keeps them, each arm's impressions and
  downloads, to show beside Changes' answers. None is built.
