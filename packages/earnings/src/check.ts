import { WHOLE_BPS } from "./earnings.ts";

export interface Drift {
  /** (ledger − Apple) ÷ Apple, in basis points: positive when the ledger holds more. */
  driftBps: number;
  /** Whether the drift, either way, is at most the threshold. */
  within: boolean;
}

/**
 * **The check:** the ledger's proceeds for a month against Apple's finance
 * report's, both in cents. Against an Apple total of nothing, any ledger
 * total but nothing drifts without bound.
 */
export const check = (ledgerCents: number, appleCents: number, thresholdBps: number): Drift => {
  const difference = ledgerCents - appleCents;
  return {
    driftBps: difference === 0 ? 0 : (difference * WHOLE_BPS) / appleCents,
    within: Math.abs(difference) * WHOLE_BPS <= thresholdBps * Math.abs(appleCents),
  };
};
