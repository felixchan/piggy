# @piggy/ledger-sample

A plausible ledger for a made-up app, **Tidewise**, for tests and pictures.
The owner's database never holds its numbers.

- `sampleLedger({ seed?, days?, end?, campaigns?, webhook?, lifts?, creators? })` is **pure and deterministic**: the
  same seed always makes the same ledger. By default, 120 days ending
  2026-10-29:
  - App Store Connect's facts for each day, by country (us, au, gb, ca, nz)
    and source type: impressions, product page views, downloads,
    redownloads, deletions, sessions and active devices;
  - a few hundred anonymous subscribers (`anon-<seed>-…`), nine in ten
    starting with a seven-day trial, on a monthly or an annual plan, with
    conversions, renewals, cancellations, expiries and refunds, and three
    sandbox purchases;
  - RevenueCat's daily facts by country (active subscriptions and trials,
    MRR, revenue, and the charts the daily import can't see the events of:
    new trials, new paying, churn's actives and expiries, transactions and
    refunds), computed from those events, so the two halves agree.
  - for each campaign token in `campaigns` (none by default), the store's
    daily `store.campaign_page_views` and `store.campaign_downloads` by
    country: a small share of the page views, fixed per campaign, well
    below the totals as Apple's Detailed reports are. They come from a
    stream of their own, so asking for campaigns changes nothing else.
  - `sampleDeclared` is what each source's importer would declare,
    RevenueCat's daily events among it.
  - `webhook: false` leaves out what only RevenueCat's webhook delivers:
    the events are what the daily import sees (payments, a trial's
    conversion read as a purchase), and the facts are the same. So
    Tidewise shows both paths: the numbers from the events, or from the
    charts.
  - `lifts` (none by default) are made-up changes that worked, or didn't:
    from each lift's `from` day on, the store's rate into its `step`
    (`page_views` from impressions, or `downloads` from page views) is
    multiplied by `by`. Nothing before the first lift's day changes; from
    it, the store and the subscribers its downloads bring do.
  - `creators: true` (off by default) adds the creators' subscribers
    (`sampleCreators`), written by hand and dated back from
    the sample's end, on the monthly plan after a free month, every paid
    event with its proceeds (the price less a 15% commission, to the cent):
    - Maya's three on iOS carry her word `maya` on every event (the app's
      `$campaign`) and redeemed her code inside the program's Apple offer
      `partners`: the free start pays nothing and carries the offer, and the
      payments after it are plain renewals with none, as RevenueCat sends
      them. One has renewed for fourteen months, past a twelve-month window;
      one is refunded;
    - Luna's two on Android carry her word `luna` on every event (the
      app's `$campaign`): one converts and renews, one lets the trial lapse.

    The other subscribers and the store are unchanged; RevenueCat's charts
    count the creators' subscribers too. Without the webhook, the offer and
    the word are gone, as from the daily import.
- `writeSample(url, options?)` (`@piggy/ledger-sample/write`) writes it
  under the Tidewise project, one import per source, through
  `@piggy/imports`' `writeImport`. **It refuses any database not named
  `piggy_test…`.**

```
DATABASE_URL=postgresql://…/piggy_test_<namespace>_look pnpm --filter @piggy/ledger-sample write
```

`PIGGY_SAMPLE_SEED` picks another seed, `PIGGY_SAMPLE_CAMPAIGNS`
(comma-separated tokens, such as `city-sydney,video-uv-myth-1`) the
campaigns, and `PIGGY_SAMPLE_CREATORS=1` the creators' subscribers.
