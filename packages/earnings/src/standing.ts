import { type HoldReason, holdReasons } from "@piggy/creators";

/** What a line's standing is read from. */
export interface StandingLine {
  proceedsCents: number;
  amountCents: number;
  payableAt: Date;
  /** The payout, once one pays it. */
  payoutId: string | null;
}

/**
 * Where a creator's money stands: each unpaid line is still in its hold
 * (`pending`), or past it (`payable`, or `held` while an open hold holds
 * it: the creator's, or its subscriber's); a paid line is `paid`. Every sum is integer cents, and
 * `earned` is all four.
 */
export interface Standing {
  proceedsCents: number;
  earnedCents: number;
  pendingCents: number;
  payableCents: number;
  heldCents: number;
  paidCents: number;
}

/** A creator's lines summed by where they stand at `asOf`; `held` says which an open hold holds. */
export const standing = <L extends StandingLine>(
  lines: readonly L[],
  { asOf, held }: { asOf: Date; held: (line: L) => boolean },
): Standing => {
  const where = (line: L): keyof Standing => {
    if (line.payoutId !== null) return "paidCents";
    if (line.payableAt > asOf) return "pendingCents";
    return held(line) ? "heldCents" : "payableCents";
  };
  const sums: Standing = {
    proceedsCents: 0,
    earnedCents: 0,
    pendingCents: 0,
    payableCents: 0,
    heldCents: 0,
    paidCents: 0,
  };
  for (const line of lines) {
    sums.proceedsCents += line.proceedsCents;
    sums.earnedCents += line.amountCents;
    sums[where(line)] += line.amountCents;
  }
  return sums;
};

/**
 * **Which lines the open holds hold** (core's `holdReasons`): every line
 * of the creator under a hold of the creator; under a hold of a
 * subscriber, only that attribution's lines.
 */
export const heldBy = (open: readonly { reason: HoldReason; ref: string | null }[]) => {
  const creatorHeld = open.some((hold) => holdReasons[hold.reason].holds === "creator");
  const subscribers = new Set(
    open.filter((hold) => holdReasons[hold.reason].holds === "subscriber").map((hold) => hold.ref),
  );
  return (line: { attributionId: string }): boolean =>
    creatorHeld || subscribers.has(line.attributionId);
};
