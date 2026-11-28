import { type StoreCheck, storeCheckRules } from "@piggy/creators";
import { check } from "./check.ts";
import { earningTypes } from "./earnings.ts";
import { type EarningEvent, production } from "./events.ts";
import { toCents } from "./money.ts";

const DAY_MS = 86_400_000;

/** One store's payout into the payout provider's account, as the check reads it. */
export interface Deposit {
  amountCents: number;
  postedAt: Date;
}

export interface StoreCheckOptions {
  now: Date;
  /** How many days after a payment the stores pay it: the ledger's window ends this long before now. */
  lagDays: number;
  thresholdBps: number;
  /** The check's own rules: its window, and the deposits it takes to tell anything. */
  rules?: { windowDays: number; minDeposits: number };
}

const window = (until: Date, days: number) => ({
  from: new Date(until.getTime() - days * DAY_MS),
  until,
});

const within = (moment: Date, { from, until }: { from: Date; until: Date }) =>
  moment >= from && moment < until;

/**
 * **The check of what the stores paid against what the ledger says they
 * owed**, rough by construction:
 * - **paid:** the stores' deposits at the payout provider over the last `windowDays`;
 * - **owed:** the proceeds of the ledger's production payments and refunds
 *   (the types that earn) over `windowDays` ending `lagDays` before now,
 *   since the stores pay about a month after a month closes;
 * - the drift is `check()`, against the threshold.
 * With fewer than `minDeposits` deposits it is too early to tell. Apple's
 * fiscal months aren't modelled.
 */
export const storeCheck = (
  deposits: readonly Deposit[],
  events: readonly EarningEvent[],
  { now, lagDays, thresholdBps, rules = storeCheckRules }: StoreCheckOptions,
): StoreCheck => {
  const paidWindow = window(now, rules.windowDays);
  // The deposits' window includes now itself: a deposit posted this moment counts.
  const paid = deposits.filter(
    (deposit) => deposit.postedAt >= paidWindow.from && deposit.postedAt <= now,
  );
  const owedWindow = window(new Date(now.getTime() - lagDays * DAY_MS), rules.windowDays);
  const owed = production(events).filter(
    (event) =>
      event.type in earningTypes && event.proceeds !== null && within(event.occurredAt, owedWindow),
  );
  const paidCents = paid.reduce((sum, deposit) => sum + deposit.amountCents, 0);
  const owedCents = owed.reduce((sum, event) => sum + toCents(event.proceeds ?? 0), 0);
  const iso = (w: { from: Date; until: Date }) => ({
    from: w.from.toISOString(),
    until: w.until.toISOString(),
  });
  const base = {
    paidCents,
    owedCents,
    deposits: paid.length,
    thresholdBps,
    paidWindow: iso(paidWindow),
    owedWindow: iso(owedWindow),
  };
  if (paid.length < rules.minDeposits) return { ...base, verdict: "too_early", driftBps: null };
  const drift = check(owedCents, paidCents, thresholdBps);
  return { ...base, verdict: drift.within ? "within" : "over", driftBps: drift.driftBps };
};
