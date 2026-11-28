# @piggy/connector-app-store-connect

Kind `app-store-connect`: Apple's own numbers for the app, through the App
Store Connect API.

- **Settings:** `issuerId` (a UUID), `keyId` (ten capitals and digits),
  `appId` (the app's Apple ID, optional until Tidewise exists; the importer
  waits for it; it mirrors the project's own App Store id, `fromProject`,
  so the form starts from the project's and says when the two differ),
  `providerToken` (the `pt` of Apple's campaign links, the same for every
  link of the account and not secret; Apple gives it with the first
  campaign link once the app has analytics, and `@piggy/links` leaves it
  out until then), `vendorNumber` (for Sales and Trends, optional; the
  importer reads Apple's Subscription Offer Redemption report with it,
  the count the creators' codes are checked against).
- **Secret:** `privateKey`, the `.p8` file's whole text.
- **Check:** `signToken` signs an ES256 JWT with `jose` (`kid` the key id,
  `iss` the issuer, `aud: appstoreconnect-v1`, twenty minutes), then
  `GET https://api.appstoreconnect.apple.com/v1/apps?limit=1`. A key that
  won't import is reason `secret`, and Apple is not asked.
- **Help:** nine steps, from Users and Access → Integrations → App Store
  Connect API to the app id and the provider token. The key is a Team key with Sales access.
  Apple's table of roles ("Downloading Analytics Reports"): only Admin may
  manage report requests (create and delete them); Admin, Sales and
  Reports, and Finance may list and download the reports. So the help says
  to start the reports once with an Admin key (save it, Run now, then save
  the Sales key again). One step says the creator program's offer and codes
  need a key with the App Manager or Admin role.
- **`signToken`** and **`messageOf`** are exported: the importer
  (`@piggy/importer-app-store-connect`) signs and reads Apple's refusals
  through them.

## Offer codes (`offer-codes.ts`)

The client the worker calls to make the creator program's one offer and
each creator's custom code inside it. Every call is signed with
`signToken` through `appleApi` (`api.ts`: a signed JSON:API call, page
after page, and `AppleRefused`, which carries Apple's status, code, title
and detail).

| Function | Apple's call |
|---|---|
| `subscriptions(appId)` | `GET /v1/apps/{id}/subscriptionGroups?include=subscriptions` |
| `offers(subscriptionId)` | `GET /v1/subscriptions/{id}/offerCodes` |
| `createOffer(offer)` | `POST /v1/subscriptionOfferCodes`, the prices inline as `included` |
| `customCodes(offerId)` | `GET /v1/subscriptionOfferCodes/{id}/customCodes` |
| `createCustomCode(code)` | `POST /v1/subscriptionOfferCodeCustomCodes`, with no expiry |
| `deactivateCustomCode(id)` | `PATCH` the custom code with `active: false` |

- **Piggy never switches an offer off:** changing the program's terms
  means a new offer, by the owner's hand. Only a creator's code is switched off,
  when their deal ends.
- **Piggy's own limits** (`offerCodeLimits`, one table, a second argument
  to override) are checked before Apple is asked: ten active offers per
  subscription (counted by `offers()` first), a custom code of letters and
  digits at most 64 long, and a free offer of at most 90 days
  (`THREE_DAYS` to `THREE_MONTHS`). A refusal is `OfferCodeRefused`, naming
  the limit.
- **A free offer sends each territory alone,** with no price point. Whether
  Apple wants a price point per territory for a free offer is unconfirmed;
  the first live call says.
- **The recordings are shaped from Apple's documentation, not yet recorded
  live** (`fixtures/offer-codes/README.md`, `OFFER_CODES_RECORDED`).
