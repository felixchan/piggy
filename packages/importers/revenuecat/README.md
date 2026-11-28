# @piggy/importer-revenuecat

RevenueCat's half of the ledger: `revenueCatImporter`, for the
`revenuecat` connection (`@piggy/connector-revenuecat`). Every field is
named from RevenueCat's own pages, read on 2026-10-30: API v2's Charts &
Metrics, Customer, Subscription and Subscription Transactions, and the
webhooks' setup page and Event Types and Fields. No key exists yet, so the
fixtures are written by hand from those pages.

## Each day (`run`)

1. **The daily facts** (`charts.ts`), over the import's window, in UTC.
   Each chart's measures are kept in the order the Charts & Metrics page
   lists them, and a rate is never kept: the arithmetic makes each rate
   from its counts.

   | Chart | The page's line | Measures kept, in order | Adds up by |
   |---|---|---|---|
   | `actives` | "Active (paying) subscriptions" | `subs.active` | `last` |
   | `trials` | "Active trials" | `subs.active_trials` | `last` |
   | `mrr` | "Monthly recurring revenue" | `subs.mrr` | `last` |
   | `revenue` | "revenue (…) and number of transactions" | `subs.revenue` (the transactions not kept) | `sum` |
   | `trials_new` | "New trials" | `subs.trials_new` | `sum` |
   | `actives_new` | "New paying subscriptions, including trial conversions, resubscriptions, and product changes" | `subs.paid_new` | `sum` |
   | `churn` | "Churn rate: active and expired subscriptions per period" | `subs.churn_actives`, `subs.churn_expired` (the rate not kept) | `last`, `sum` |
   | `refund_rate` | "transactions per period, refunds, refund rate" | `subs.transactions`, `subs.refunds` (the rate not kept) | `sum` |

   - `GET /v2/projects/{id}/charts/{chart}/options` first: the day
     resolution's id is the chart's to give, never assumed.
   - Then `GET …/charts/{chart}?realtime=true&resolution=<id>&start_date&end_date&currency=USD`.
     `realtime=true` is RevenueCat's default, the dashboard's own numbers;
     its revenue endpoint calls the realtime revenue chart authoritative.
   - Each value is a data point `[time, measure, …]`, the time in
     milliseconds as everywhere in API v2. A measure with no value (null)
     that day writes nothing: unknown, never 0. A point outside the days
     asked for fails the import, so a misread reply never writes a wrong day.
   - **A chart with more than one measure can be misread,** so its reply's
     `measures` are checked: each one kept must carry the unit the table
     names (`#` a count, `$` money), in order. Otherwise the import fails
     and names every measure RevenueCat gave, so the fix is one line here.
   - No dims yet: the documentation doesn't say how a segmented reply lays
     out its values, so `country` waits for a real reply.
2. **The backfill** (`backfill.ts`): every customer
   (`GET …/customers`), each one's subscriptions
   (`GET …/customers/{id}/subscriptions`), and each subscription's
   transactions (`GET …/subscriptions/{id}/transactions`, oldest first).
   Lists are followed by `next_page`, 100 to a page.
   - **It derives only what is certain.** A paid transaction is a
     `purchased` (the subscription's first paid one) or a `renewed`, under
     `txn:<the transaction's id>`, the id the webhook gives it too.
   - A transaction that paid nothing is not kept: a free trial and an
     offer look the same in its fields.
   - The log line counts what it walked: customers, subscriptions,
     transactions, kept, unpaid. Never an id.

**What the backfill can't see,** and so only the webhook writes. The
importer declares it (`dailyEvents: backfilledTypes`, `purchased` and
`renewed`), so until the webhook delivers, the arithmetic reads the charts
for what needs the rest (`@piggy/metrics`' `summary`):

| Ledger type | Why |
|---|---|
| `trial_started` | No transaction field says it was a trial. A trial pays nothing, so its transaction is not kept. |
| `trial_converted` | Nothing says the period before was a trial. The first paid transaction is `purchased`. |
| `trial_cancelled` | No field dates a cancellation. |
| `cancelled` | No field dates a cancellation; `auto_renewal_status` says only what is true now. |
| `uncancelled` | No field dates it. |
| `refunded` | A transaction carries no refund or its date. |
| `expired` | A subscription's `ends_at` is when it ends, not that it lapsed, and no status list is documented. |
| `billing_issue` | No field dates it. |
| `product_changed` | `pending_changes` and `product_change` say what will happen, not when it did. |

## As it happens (`receive`)

RevenueCat's webhook (`POST /api/hooks/revenuecat/<slug>`, the api) hands
each delivery's body to `receive` (`events.ts`). **The mapping is a table,**
`eventTypes`, RevenueCat's type to the ledger's, the first rule that fits:

| RevenueCat | When | Ledger type |
|---|---|---|
| `INITIAL_PURCHASE` | `period_type` `TRIAL` | `trial_started` |
| `INITIAL_PURCHASE` | `price` 0 (an offer code's free month, whatever its period) | `trial_started` |
| `INITIAL_PURCHASE` | otherwise | `purchased` |
| `NON_RENEWING_PURCHASE` | | `purchased` |
| `RENEWAL` | `is_trial_conversion` true | `trial_converted` |
| `RENEWAL` | otherwise | `renewed` |
| `CANCELLATION` | `cancel_reason` `CUSTOMER_SUPPORT` | `refunded` |
| `CANCELLATION` | `period_type` `TRIAL` | `trial_cancelled` |
| `CANCELLATION` | otherwise | `cancelled` |
| `UNCANCELLATION` | | `uncancelled` |
| `EXPIRATION` | | `expired` |
| `BILLING_ISSUE` | | `billing_issue` |
| `PRODUCT_CHANGE` | | `product_changed` |
| `TEST` and every other type | | not kept; counted in the log line |

- **The fields kept:** `subscriber` from `app_user_id`; `product_id`;
  `period_type`, lowercased (all five: `trial`, `intro`, `normal`,
  `promotional`, `prepaid`); `price` (USD, negative for a refund);
  `country_code`; `store`, lowercased (as the Subscription object writes
  it); `environment`, lowercased; `expiration_at_ms` as `expiresAt`.
- **The money and the creator:**
  - `proceeds` is `price × (1 − tax_percentage −
    commission_percentage)`, computed exactly and rounded half to even to
    the cent (`@piggy/earnings`' decimals). Both shares are fractions
    from 0 to 1; a value outside refuses the delivery, so a percent where
    a fraction belongs never passes. A missing share leaves the proceeds
    null. `takehome_percentage` is deprecated and not read.
  - `offer` is `offer_code`: Apple's offer reference name, or null.
  - `campaign` is `subscriber_attributes.$campaign.value`, trimmed and
    lower-cased: the creator's word the app recorded. It is the one
    attribute read.
  - The backfill keeps `revenue_in_usd.proceeds` as the proceeds. No REST
    v2 object carries an offer or an attribute, so the backfill leaves
    both null, and the webhook fills them in: the ledger takes a later
    sighting's proceeds, offer and word only where it holds null, and
    nothing else.
- **The ids:** a transaction (`trial_started`, `purchased`, `renewed`,
  `trial_converted`) is `txn:<transaction_id>` and happened at
  `purchased_at_ms`; any other is `evt:<id>` and happened at
  `event_timestamp_ms`. A redelivery reuses `id`, so it is ignored.
- **Never read:** any subscriber attribute but `$campaign`, `aliases`,
  `original_app_user_id`, or anything else about the person. The schema
  names only the fields above, and zod drops the rest.

## Replay

`recordings` answers the eight charts and their options over
`RECORDED_WINDOW` (2026-10-22 to 2026-10-28), and three customers on two
pages, for project `RECORDED_PROJECT` (`proj1ab2c3d4`, the documentation's
example). The customers carry an email and a name in their attributes,
which the tests show never reach a row or a log line.

## Later

- **The backfill walks weekly once the webhook is live.** Walking every
  customer each day is fine while Tidewise has hundreds. Once Piggy has a
  public address and RevenueCat sends each event as it happens, the
  daily import keeps the charts and the walk drops to once a week, a check
  that nothing was missed.
- **The charts' `country` dim,** once a real reply shows how a segmented
  chart lays out its values.
