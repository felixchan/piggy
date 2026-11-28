import { dayIn, formatCents } from "@piggy/core";
import { z } from "zod";

/**
 * Paying creators what they earned, through the program's payout provider
 * (`provider.ts`): a payee's invite, a payout's life, the monthly batch
 * the owner approves, and the rough check of what the stores paid. What
 * may happen is data, here; the worker and the api enforce it. Every day
 * here is the owner's, in the zone each function is given.
 */

// ── How a creator is paid ────────────────────────────────────────────────

/** A payment method: a key of the provider's declaration (`ach`). */
export const PaymentMethod = z.string().min(1).max(40);
export type PaymentMethod = z.infer<typeof PaymentMethod>;

/**
 * A creator's invite to the provider: `asked` while Piggy is to make it,
 * then the provider's own statuses. `asked` and `created` are open: the
 * worker reads them until they close.
 */
export const inviteStatuses = ["asked", "created", "completed", "expired", "declined"] as const;
export type InviteStatus = (typeof inviteStatuses)[number];
export const openInviteStatuses = ["asked", "created"] as const satisfies readonly InviteStatus[];

// ── Payouts ──────────────────────────────────────────────────────────────

/**
 * **A payout's life, each a row:** approved in the batch, `sending` while
 * the worker asks the provider, `awaiting_approval` while a wire waits in
 * the provider's approval queue, `pending` once the provider has the
 * transaction, then `sent` or `failed`. A failed payout's lines are
 * unlinked, so the next batch pays them.
 */
export const payoutStatusRows = {
  approved: { title: "Approved", final: false },
  sending: { title: "Sending", final: false },
  /** `{provider}` is the provider's name. */
  awaiting_approval: { title: "Awaiting {provider}'s approval", final: false },
  pending: { title: "Pending", final: false },
  sent: { title: "Sent", final: true },
  failed: { title: "Failed", final: true },
} as const satisfies Record<string, { title: string; final: boolean }>;
export type PayoutStatus = keyof typeof payoutStatusRows;
export const payoutStatuses = Object.keys(payoutStatusRows) as [PayoutStatus, ...PayoutStatus[]];
export const PayoutStatus = z.enum(payoutStatuses);

/** A batch's month, `YYYY-MM`, in the owner's zone. */
export const Period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "a month, YYYY-MM");
export type Period = z.infer<typeof Period>;

/** The month a moment falls in, in a zone (the owner's). */
export const periodOf = (moment: Date, zone: string): Period => dayIn(moment, zone).slice(0, 7);

/** The idempotency key of a payout at the provider: one per payout, so a retry pays once. */
export const payoutKey = (payoutId: string): string => `payout:${payoutId}`;

// ── The check ────────────────────────────────────────────────────────────

/**
 * **The check's own rules:** the window the deposits and the ledger are
 * each read over, and how many store deposits it takes to tell anything.
 * The lag and the threshold are the program's settings.
 */
export const storeCheckRules = { windowDays: 90, minDeposits: 2 } as const;

/** Beside the check's numbers, always: what it is and isn't. */
export const STORE_CHECK_LINE =
  "a rough check of what the stores paid against what RevenueCat reported, not an audit";

/** What the check came to, each a row: its title, and whether approving then needs the owner's note. */
export const storeCheckVerdicts = {
  too_early: { title: "Too early to tell", needsNote: false },
  within: { title: "Within the threshold", needsNote: false },
  over: { title: "Over the threshold", needsNote: true },
} as const satisfies Record<string, { title: string; needsNote: boolean }>;
export type StoreCheckVerdict = keyof typeof storeCheckVerdicts;
export const StoreCheckVerdict = z.enum(
  Object.keys(storeCheckVerdicts) as [StoreCheckVerdict, ...StoreCheckVerdict[]],
);

const Window = z.object({ from: z.iso.datetime(), until: z.iso.datetime() });

/** The check, as the batch carries it: the two sums, the deposits counted, the drift and the windows. */
export const StoreCheck = z.object({
  verdict: StoreCheckVerdict,
  /** What the stores' deposits came to at the provider. */
  paidCents: z.number().int(),
  /** What the ledger says the stores owed. */
  owedCents: z.number().int(),
  deposits: z.number().int().min(0),
  /** (owed − paid) ÷ paid, in basis points; null when too early to tell. */
  driftBps: z.number().nullable(),
  thresholdBps: z.number().int(),
  paidWindow: Window,
  owedWindow: Window,
});
export type StoreCheck = z.infer<typeof StoreCheck>;

// ── The batch ────────────────────────────────────────────────────────────

const Cents = z.number().int();

/** One creator's payout in a batch: their sum, the lines it pays, and how it is sent. */
export const BatchPayout = z.object({
  creatorId: z.uuid(),
  creatorName: z.string().min(1),
  amountCents: Cents.min(1),
  paymentMethod: PaymentMethod,
  /** The earnings lines it pays, exactly: approving links these and no others. */
  lineIds: z.array(z.uuid()).min(1),
});
export type BatchPayout = z.infer<typeof BatchPayout>;

/** Why a creator's balance carries to a later batch, each a row with its words. */
export const carryReasons = {
  held: { title: "Held" },
  negative: { title: "A negative balance carries; it is never billed" },
  under_minimum: { title: "Under the minimum" },
} as const satisfies Record<string, { title: string }>;
export type CarryWhy = keyof typeof carryReasons;
export const CarryWhy = z.enum(Object.keys(carryReasons) as [CarryWhy, ...CarryWhy[]]);

/** A creator's balance that carries, and why. */
export const CarriedBalance = z.object({
  creatorId: z.uuid(),
  creatorName: z.string().min(1),
  amountCents: Cents,
  lines: z.number().int().min(1),
  why: CarryWhy,
  /** A hold's words, when held. */
  reason: z.string().nullable(),
});
export type CarriedBalance = z.infer<typeof CarriedBalance>;

/** The proposal kind a month's batch is: the worker makes it, the api's registry applies it. */
export const PAYOUT_BATCH = "payout_batch";

/** A `payout_batch` proposal's payload: the month, each creator's payout, what carries, and the check. */
export const PayoutBatchPayload = z.object({
  period: Period,
  /** The batch's moment: lines payable by then are in it. */
  asOf: z.iso.datetime(),
  payouts: z.array(BatchPayout).min(1),
  carried: z.array(CarriedBalance),
  check: StoreCheck,
});
export type PayoutBatchPayload = z.infer<typeof PayoutBatchPayload>;

/** A batch in one line, in the program's currency: "Payouts for 2026-10: $34.00 to 1 creator". */
export const payoutBatchSummary = (batch: PayoutBatchPayload, currency: string): string => {
  const total = batch.payouts.reduce((sum, payout) => sum + payout.amountCents, 0);
  const n = batch.payouts.length;
  return `Payouts for ${batch.period}: ${formatCents(total, currency)} to ${n} creator${n === 1 ? "" : "s"}`;
};

/** Why approving a batch is refused without the owner's note; null when it needs none or has one. */
export const batchNoteRefusal = (batch: PayoutBatchPayload, note: string): string | null =>
  storeCheckVerdicts[batch.check.verdict].needsNote && note.trim() === ""
    ? "the check is over its threshold: approving this batch needs a note saying why it is right"
    : null;
