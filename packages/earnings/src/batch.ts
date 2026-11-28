import type { EarningsLine } from "./earnings.ts";

export interface BatchOptions {
  /** The batch's moment: lines payable on or before it are taken. */
  asOf: Date;
  /** A creator's balance under this carries to the next batch. */
  minimumCents: number;
  /** Creators held out of the batch, each with why (a post missing its disclosure, no tax form). */
  held: ReadonlyMap<string, string>;
  /** Subscribers whose lines alone are held, each with why (more than Apple counted for the code). */
  heldSubscribers?: ReadonlyMap<string, string>;
}

/** What the batch reads of a line: whose it is and whose subscriber, its amount, and when it may be paid. */
export type BatchLine = Pick<EarningsLine, "creator" | "subscriber" | "amountCents" | "payableAt">;

/** One creator's payable lines, summed. */
export interface Balance<L extends BatchLine = EarningsLine> {
  creator: string;
  amountCents: number;
  lines: L[];
}

/** Why a balance carries instead of being paid. */
export type CarryReason =
  | { why: "held"; reason: string }
  | { why: "negative" }
  | { why: "under_minimum" };

export type Carried<L extends BatchLine = EarningsLine> = Balance<L> & { carries: CarryReason };

export interface Batch<L extends BatchLine = EarningsLine> {
  payouts: Balance<L>[];
  carried: Carried<L>[];
}

/** A balance as it is gathered: a held subscriber's lines gather apart, with why. */
type Gathered<L extends BatchLine> = Balance<L> & { subscriberHold?: string };

/**
 * **Why a balance carries,** the first rule that fits; none, and it is
 * paid. A held creator carries whatever the balance, and so do a held
 * subscriber's lines, gathered apart; a negative balance is never billed; a
 * balance under the minimum, or of nothing, waits.
 */
const carryRules: readonly ((
  balance: Gathered<BatchLine>,
  options: BatchOptions,
) => CarryReason | undefined)[] = [
  ({ creator, subscriberHold }, { held }) => {
    const reason = held.get(creator) ?? subscriberHold;
    return reason === undefined ? undefined : { why: "held", reason };
  },
  ({ amountCents }) => (amountCents < 0 ? { why: "negative" } : undefined),
  ({ amountCents }, { minimumCents }) =>
    amountCents === 0 || amountCents < minimumCents ? { why: "under_minimum" } : undefined,
];

/**
 * **The batch:** of the unpaid lines given, those payable on or before
 * `asOf`, summed per creator; a held subscriber's lines are summed apart,
 * so they carry while the rest is paid. Each balance is a payout, or
 * carries with its reason. Lines not yet payable are left for a later
 * batch.
 */
export const batch = <L extends BatchLine = EarningsLine>(
  unpaid: readonly L[],
  options: BatchOptions,
): Batch<L> => {
  const balances = new Map<string, Gathered<L>>();
  for (const line of unpaid) {
    if (line.payableAt > options.asOf) continue;
    const subscriberHold = options.heldSubscribers?.get(line.subscriber);
    const key =
      subscriberHold === undefined ? line.creator : `${line.creator}\u0000${subscriberHold}`;
    const balance = balances.get(key) ?? {
      creator: line.creator,
      amountCents: 0,
      lines: [],
      ...(subscriberHold === undefined ? {} : { subscriberHold }),
    };
    balance.amountCents += line.amountCents;
    balance.lines.push(line);
    balances.set(key, balance);
  }
  const out: Batch<L> = { payouts: [], carried: [] };
  for (const gathered of balances.values()) {
    const { subscriberHold: _, ...balance } = gathered;
    const carries = carryRules.map((rule) => rule(gathered, options)).find(Boolean);
    if (carries) out.carried.push({ ...balance, carries });
    else out.payouts.push(balance);
  }
  return out;
};
