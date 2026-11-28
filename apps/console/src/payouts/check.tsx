import { STORE_CHECK_LINE, type StoreCheck, storeCheckRules } from "@piggy/creators";
import { Badge } from "@piggy/ui/components/badge";
import { cents, checkBadges, drift, share } from "../lib/creators.ts";
import { day, number } from "../lib/format.ts";

/** One figure of the check: its name, its value, and what it was read over. */
function Figure({ label, value, over }: { label: string; value: string; over: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
      <dd className="text-xs text-muted-foreground">{over}</dd>
    </div>
  );
}

const span = (window: { from: string; until: string }) =>
  `${day(window.from)} to ${day(window.until)}`;

/**
 * **The check, honestly:** what the stores paid into the payout provider's
 * account against what the ledger says they owed, in the program's
 * currency, the drift against its threshold, and beside the numbers what
 * it is: a rough check, not an audit.
 */
export function CheckCard({
  check,
  money: { currency },
}: {
  check: StoreCheck;
  money: { currency: string };
}) {
  const badge = checkBadges[check.verdict];
  return (
    <section aria-label="The check" className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">The check</span>
        <Badge variant={badge.variant}>{badge.label}</Badge>
      </div>
      <p className="text-muted-foreground">
        This is {STORE_CHECK_LINE}.
        {check.verdict === "too_early" &&
          ` Too early to tell: ${number(check.deposits)} store deposit${check.deposits === 1 ? "" : "s"} in the window, and it takes ${storeCheckRules.minDeposits}.`}
      </p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Figure
          label="Paid, the stores' deposits"
          value={cents(check.paidCents, currency)}
          over={`${number(check.deposits)} deposits, ${span(check.paidWindow)}`}
        />
        <Figure
          label="Owed, the ledger's proceeds"
          value={cents(check.owedCents, currency)}
          over={span(check.owedWindow)}
        />
        <Figure label="Drift" value={drift(check.driftBps)} over="owed against paid" />
        <Figure label="Threshold" value={share(check.thresholdBps)} over="either way" />
      </dl>
      {check.verdict === "over" && (
        <p className="text-destructive">
          Over the threshold: approving needs a note saying why the batch is right.
        </p>
      )}
    </section>
  );
}
