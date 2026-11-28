# @piggy/metrics

The arithmetic over the ledger. **Pure:** every function takes facts and
events and returns numbers; nothing here reads a database or is stored. The
api calls it on the server, and each function is tested on a small ledger
worked by hand.

- `series(facts, metric, { grain, by?, where? })`: a metric by day, week
  (from Monday) or month, each period added up by the metric's own rule in
  the registry (`sum`, `last`, `mean`, `weightedBy`), one line per value of
  `by`. `total(facts, metric, where?)` is one period's sum of the same kind.
  A day's facts are taken to split it: a source writes one fact per dims
  combination, never a total beside its parts.
- `funnel(facts, events, window, { subscribers? })`: impressions → product
  page views → downloads → trials started → paid, each with its rate from
  the step before and its `basis`. A store step no fact reports is `null`
  (unknown), never 0. Trials and paid count the subscribers whose first
  trial, or first payment, fell in the window (by its UTC day), or, with
  `subscribers: "charts"`, RevenueCat's `subs.trials_new` and
  `subs.paid_new`.
- `cohorts(events, { grain, from, asOf? })`: subscribers grouped by the week
  or month of their first trial (`trial_started`) or first payment
  (`first_paid`). Each cohort has its size, its trial-to-paid conversion
  (`convertedAt`: a trial converted at the subscriber's first payment after
  it, whatever the source called it, since an offer code's free month is
  followed by a plain renewal), and for each period every member has lived (period 0 begins at each
  member's own first event): the share paid at some time in the period, and
  the revenue per member to its end, which is realized lifetime value.
- `subscriptions(events, asOf)`: active subscribers and trials, MRR, the
  month's churn (of those paid a month before `asOf`, the share no longer
  paid) and ARPU (MRR per priced subscriber). A paid period's price is
  spread over the plan nearest its length (`plans`): an annual plan counts
  as 1/12 a month. A period the source gave no price or end for is counted
  as active but `unpriced`, outside MRR.
- `ltvEstimate(subscriptions)`: ARPU ÷ churn, `kind: "estimate"`. The
  realized curve from `cohorts` is the number to trust.

**What the ledger can't see** (`sight.ts`, `summary.ts`). Each source
declares which event types its daily import sees (`dailyEvents`); the rest
only its webhook delivers. `sightOf(sources, events)` says from when the
ledger holds every event of some types: a daily type for all time once the
source has imported, a webhook-only type from the first one delivered.
`summary(…)` makes each number from the events where `eventNeeds` says the
ledger holds what it needs, from the moment it reaches back to, and
otherwise from its source's charts, saying so in its `basis`:

| Number | Needs | Without them |
|---|---|---|
| The funnel's trials and paid | `trial_started`, `trial_converted` from the window's start | `subs.trials_new`, `subs.paid_new` |
| Active trials | the same, from a month before the end | `subs.active_trials`, its last day |
| Churn | payments, `expired`, `refunded`, from a month before | `subs.churn_expired` over the month ÷ `subs.churn_actives` on its first day |
| Active subscriptions | payments, `expired`, `refunded`, from a month before | `subs.active`, the window's last day |
| MRR, ARPU | payments | unknown |
| Cohorts | every step of a life | `held: false`, and the webhooks they wait for |

A number neither path can make is `null`, never 0.

**The definitions are data** (`definitions.ts`): one row per derived number,
its title and one plain sentence of how it is made, with a row of its own
for each number read from RevenueCat's charts. `definitions.test.ts` works
every sentence against its function on a ledger made by hand for it, so a
definition that no longer matches its function fails. `summary` carries
each number's definition key and the whole table, so the console never
holds a copy. A metric's own source note stays in the registry's
`description`.

**Which change made the difference** (`compare.ts`, `interval.ts`).
`compare(facts, events, experiment, { sources, changes })` asks one of the
funnel's four rates (`experimentRateRows`) of one change, before and after:
- the windows (`windowsOf`): `days` before the change's day, then `settle`
  days from the change's own day left out, then `days` after. The "after"
  side may still be filling: each side counts the days the ledger holds
  both its steps' counts for (`daysWithData`);
- each side's rate as a `Ratio`, from `funnel`, with the subscriber step
  counted one way on both sides: by the events only if the ledger holds
  them from the before window's first day, else by RevenueCat's charts;
- an optional `filter`, one dimension's value: each step read where it is
  reported in that value, itself or its split (the store's campaign split,
  core's `splits`), and the events of that country. `filtersOf(rate)` is
  the dimensions both steps are reported by; any other reads as unknown;
- the difference, after less before, with its 95% interval by Newcombe's
  hybrid score method from the two Wilson intervals (Newcombe 1998,
  method 10), checked against the worked examples of his Table II;
- the verdict, from `verdictRows`, the first that holds: `can't tell yet`
  while a side is unknown or under 30, while "after" fills, or while the
  interval crosses zero; `higher` or `lower` only when it lies wholly on
  one side. No p-value;
- `others`, every other change inside its days and the part it falls in,
  and `caveat`, the one sentence every result carries: before and after
  isn't a controlled test.

**Every rate is a `Ratio`:** its numerator and denominator beside its value,
and `tooFew` when the denominator is under 30 (`MIN_READABLE`).

**Subscriber events count `production` only.** Sandbox events are kept in
the ledger; `{ includeSandbox: true }` counts them too.

**Access, from events** (`timeline.ts`): `effects` is the table of what each
event type does. A trial or a payment opens a period of access until its
`expiresAt` (and ends any earlier one); an expiry or a refund closes the
current one; a cancellation only turns renewal off. Payments and refunds
are the revenue.
