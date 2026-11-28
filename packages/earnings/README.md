# @piggy/earnings

The money arithmetic of the creator system. **Pure:** its input is the
ledger's events (`SubscriberEvent`'s fields) and plain maps, its output
typed values. No database, no fetch, no stored state.

**Money is whole cents** (`number`, an integer) from the moment it leaves
the ledger. **Every tunable number is an argument**: the share, the
window, the hold, the refund's grace, the minimum, the threshold. The only
default is the refund's grace, 60 days.

- **`attribute(events, sources)`**: each subscriber's creator. The sources
  are a registry (`attributionSources`) with one row, `campaign`: the
  creator's word the app recorded, checked afterwards against Apple's
  redemption counts of each code (`redemptionCheck`).
  `sources` holds a map per source, from the value to the creator. The
  first production event, by time, that any source recognizes decides; at
  the same instant, the registry's order. It never changes after.
- **`earnings(events, attribution, terms, { holdDays, refundGraceDays })`**:
  the lines. `terms(creator, attributedAt)` gives the share (basis points)
  and the window (months) in force when the subscriber was attributed, or
  nothing. What earns is a table by event type (`earningTypes`): a payment
  (`trial_converted`, `purchased`, `renewed`) earns its proceeds before the
  window's end, a `refunded` its negative proceeds before the end plus the
  grace. The window runs from the subscriber's first payment, in calendar
  months (UTC). Sandbox events never earn; an event with no proceeds earns
  nothing and is counted as `unpriced`. Each line's amount is its proceeds
  in cents × the share ÷ 10,000, half to even; it is payable at
  `occurredAt + holdDays`.
- **`batch(unpaid, { asOf, minimumCents, held })`**: of the unpaid lines
  given, those payable on or before `asOf`, summed per creator. Each balance
  is a payout, or carries with its reason (a table of rules, in order):
  `held` with the reason given, `negative` (never billed), or
  `under_minimum`.
- **`check(ledgerCents, appleCents, thresholdBps)`**: the drift of the
  ledger's proceeds from Apple's finance report, in basis points, and
  whether it is within the threshold.
- **Helpers:** `toCents` (dollars to cents, half to even, on the decimal as
  written: 1.005 → 100, 2.675 → 268, −0.015 → −2), `halfEven`, exact
  decimal `plus`, `minus` and `times`, `toDollars`, and `addMonthsUtc`
  (core's `addMonths`: January 31 plus a month is the last day of February).
