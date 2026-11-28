# RevenueCat: what an app owes Piggy

> One page, for an app's makers. Piggy reads the app's
> subscriptions from RevenueCat, by a daily import and by RevenueCat's
> webhook. What it reads is only as good, and only as private, as the way
> the app sets RevenueCat up. These are the app's side of that.

## 1 · Who a subscriber is: an anonymous id, never an email

- **Configure the SDK without an app user id,** so RevenueCat makes its
  own anonymous one (`$RCAnonymousID:…`), or with a random id the app
  makes and keeps on the device.
- **Never an email, a name, a phone number or an account id** that
  anyone could read back to a person: not at `configure`, not at `logIn`.
- Piggy keeps that id as the subscriber (`app_user_id`) and nothing else
  about them. It never reads `original_app_user_id` or `aliases`, but they
  come with every delivery, so they must be anonymous too.

## 2 · No subscriber attribute carries anything about the person

- **Set none of RevenueCat's reserved attributes:** no `$email`,
  `$displayName`, `$phoneNumber`, and no attribution or device ids
  (`$idfa`, `$gpsAdId`, `$ip` and the like).
- **No custom attribute** that names or describes a person either.
- **The one exception is `$campaign`.** RevenueCat reserves
  it for the campaign a subscriber came from; Piggy uses it for the
  creator whose word the app recorded, on iOS and Android alike:
  - **its value names a creator, never the subscriber:** the creator's
    word (`luna`), as the app read it from Google Play's install referrer
    or as the person typed it in the app's "Have a partner code?"
    (`docs/creator-app-contract.md` §2 and §3);
  - **the app sets it before the purchase,** so the first event already
    carries it. A purchase made right after install can reach RevenueCat
    before an attribute set later is written, and that subscriber is then
    nobody's;
  - Piggy reads `subscriber_attributes.$campaign.value` and no other
    attribute, trimmed and lower-cased.
- Every other attribute is dropped by Piggy's schema before anything is
  written. But RevenueCat would hold them and send them in every webhook
  delivery, so the app doesn't set them at all.

## 3 · The names Piggy expects (for the app's makers to fill)

| What | Name in RevenueCat | Plan | Free trial or offer |
|---|---|---|---|
| Entitlement | `________` | | |
| Monthly product | `________` | month | `________` |
| Yearly product | `________` | year | `________` |
| Other product | `________` | `________` | `________` |

- Piggy keeps each event's `product_id` as written. Its arithmetic reads
  a plan from the length of the paid period (from the purchase to
  `expiration_at_ms`), never from the product's name, so a name can be
  anything; the table says which ones to expect.
- A free trial is a store offer that RevenueCat reports as `period_type`
  `TRIAL`, or a first purchase that paid nothing (an Apple offer code's
  free month). Piggy counts a trial converted at the first payment after
  it, whatever RevenueCat calls that payment.
- Piggy does not read entitlements yet. The row is there so the app's
  makers name the one the app checks.

## 4 · Where it is sent

- **The webhook:** in RevenueCat's project, an integration whose URL and
  Authorization header Piggy's console gives on the RevenueCat card
  (Connections). It needs a public address, which Piggy doesn't have yet;
  until then the daily import reads the events.
- **The signing secret** RevenueCat shows for the webhook, if any, is
  saved with the key on the same card, and Piggy then checks every
  delivery's signature.
- **Sandbox purchases** (TestFlight, StoreKit testing) are kept, marked
  sandbox, and left out of every number unless sandbox is asked for. Test
  deliveries (`TEST`) are not kept.

## 5 · What Piggy computes from it

From RevenueCat's own charts, each day (the dashboard's numbers, beside
Piggy's own): active subscriptions (`subs.active`), active trials
(`subs.active_trials`), MRR (`subs.mrr`) and revenue
(`subs.revenue`), in US dollars: RevenueCat's importer reports USD only,
so a project in another currency doesn't import it.

From the events (the webhook, and a backfill of every paid transaction):

- **Now:** active subscribers and trials, MRR, the month's churn, and ARPU.
- **Lifetime value:** ARPU ÷ churn, always labelled an estimate. The
  cohorts' realized revenue per member is the number to trust.
- **Cohorts** by the week or month of each subscriber's first trial or
  first payment: trial-to-paid conversion, the share still paying in each
  period, and the revenue per member to its end.
- **The funnel's last steps:** trials started and first paid, after the
  store's impressions, product page views and downloads.

Every rate carries its count beside it and says when there are too few
(under 30) to read. Trials, cancellations, refunds, expiries and billing
issues come only from the webhook: the backfill sees paid transactions
alone.
