import { dayIn } from "@piggy/core";
import {
  type PayoutBatchPayload,
  type PayoutDeclaration,
  type PayoutStatus,
  paymentMethodOf,
  periodOf,
  type StoreCheck,
  taxFormOf,
  taxFormRowOf,
} from "@piggy/creators";
import { type BatchLine, batch } from "./batch.ts";

/** A line as the batch proposal reads it: its id, beside what the batch reads. */
export type UnpaidLine = BatchLine & { id: string };

/** A creator as the batch names them: their name, and their country, which says how they're paid. */
export interface BatchCreator {
  name: string;
  country: string;
}

export interface BatchProposalInput {
  /** Every unpaid line of the project's creators. */
  lines: readonly UnpaidLine[];
  /** Creators held out, each with the words of their open hold. */
  held: ReadonlyMap<string, string>;
  /** Subscribers whose lines alone are held, each with the words of the hold. */
  heldSubscribers?: ReadonlyMap<string, string>;
  creators: ReadonlyMap<string, BatchCreator>;
  asOf: Date;
  minimumCents: number;
  check: StoreCheck;
  /** The program's provider: how each creator is paid, from their country. */
  provider: PayoutDeclaration;
  /** The owner's zone: the batch's month. */
  zone: string;
}

/**
 * **The month's batch, as a `payout_batch` proposal's payload:**
 * `batch()` over the unpaid lines, each creator's payout with the lines it
 * pays and how its provider sends it (from their country), what carries and why, and
 * the check. A month with nothing to pay proposes nothing: null.
 */
export const proposeBatch = ({
  lines,
  held,
  heldSubscribers,
  creators,
  asOf,
  minimumCents,
  check,
  provider,
  zone,
}: BatchProposalInput): PayoutBatchPayload | null => {
  const made = batch(lines, { asOf, minimumCents, held, heldSubscribers });
  if (made.payouts.length === 0) return null;
  const creator = (id: string) => {
    const found = creators.get(id);
    if (!found) throw new Error(`the batch has lines of a creator it can't name: ${id}`);
    return found;
  };
  const byName = (a: { creatorName: string }, b: { creatorName: string }) =>
    a.creatorName.localeCompare(b.creatorName);
  return {
    period: periodOf(asOf, zone),
    asOf: asOf.toISOString(),
    payouts: made.payouts
      .map((balance) => ({
        creatorId: balance.creator,
        creatorName: creator(balance.creator).name,
        amountCents: balance.amountCents,
        paymentMethod: paymentMethodOf(provider, creator(balance.creator).country),
        lineIds: balance.lines.map((line) => line.id),
      }))
      .sort(byName),
    carried: made.carried
      .map((balance) => ({
        creatorId: balance.creator,
        creatorName: creator(balance.creator).name,
        amountCents: balance.amountCents,
        lines: balance.lines.length,
        why: balance.carries.why,
        reason: balance.carries.why === "held" ? balance.carries.reason : null,
      }))
      .sort(byName),
    check,
  };
};

/** A payout as the year's totals read it. */
export interface SentPayout {
  creatorId: string;
  amountCents: number;
  status: PayoutStatus;
  sentAt: Date | null;
}

/** The calendar year a moment falls in, in a zone (the owner's). */
export const yearOf = (moment: Date, zone: string): number =>
  Number(dayIn(moment, zone).slice(0, 4));

/**
 * **Each creator's year:** the payouts the provider sent them in a
 * calendar year of the owner's zone, summed in cents. Only what was sent
 * counts, by the day it was sent.
 */
export const yearTotals = (
  payouts: readonly SentPayout[],
  year: number,
  zone: string,
): Map<string, number> => {
  const totals = new Map<string, number>();
  for (const payout of payouts) {
    if (
      payout.status !== "sent" ||
      payout.sentAt === null ||
      yearOf(payout.sentAt, zone) !== year
    ) {
      continue;
    }
    totals.set(payout.creatorId, (totals.get(payout.creatorId) ?? 0) + payout.amountCents);
  }
  return totals;
};

/** One line of the year-end card: a creator the provider files its year-end form for, and their year. */
export interface YearEndLine {
  creatorId: string;
  name: string;
  totalCents: number;
}

/**
 * **The year-end card,** shown in the provider's filing month for the
 * year before: the creators whose tax form carries the year-end form and whose
 * year is at or over the threshold. The provider files them; the card is the owner's reminder.
 * Null outside that month, and for a provider with no year-end form.
 */
export const yearEndCard = (
  payouts: readonly SentPayout[],
  creators: ReadonlyMap<string, BatchCreator>,
  {
    now,
    zone,
    provider,
    thresholdCents,
  }: { now: Date; zone: string; provider: PayoutDeclaration; thresholdCents: number },
): { year: number; creators: YearEndLine[] } | null => {
  if (provider.yearEnd === null) return null;
  if (Number(dayIn(now, zone).slice(5, 7)) !== provider.yearEnd.month) return null;
  const year = yearOf(now, zone) - 1;
  const files = (country: string) =>
    taxFormRowOf(provider, taxFormOf(provider, paymentMethodOf(provider, country))).yearEnd;
  const listed = [...yearTotals(payouts, year, zone)].flatMap(([creatorId, totalCents]) => {
    const creator = creators.get(creatorId);
    return creator && files(creator.country) && totalCents >= thresholdCents
      ? [{ creatorId, name: creator.name, totalCents }]
      : [];
  });
  return { year, creators: listed.sort((a, b) => a.name.localeCompare(b.name)) };
};
