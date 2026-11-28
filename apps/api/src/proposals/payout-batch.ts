import {
  batchNoteRefusal,
  PAYOUT_BATCH,
  PayoutBatchPayload,
  payoutBatchSummary,
} from "@piggy/creators";
import { money, payouts, proposals } from "@piggy/db";
import { earningTypes } from "@piggy/earnings";
import { defineProposalKind } from "./kind.ts";

/** A line's type, as a statement sums it: a payment, or a refund. */
const isPayment = (type: string) =>
  type in earningTypes && earningTypes[type as keyof typeof earningTypes].payment;

/**
 * **The month's payouts**: the worker proposes it on
 * payday, and the owner's one click approves it. While one batch of a project
 * waits, no other is proposed. Over the check's threshold, approving needs
 * the owner's note. Approving, in its one transaction, makes a payout per creator
 * (`approved`), links each line it pays, and writes each creator's
 * statement. Once committed, the worker is asked to send them: the payout
 * provider is never called inside the approval.
 */
export const payoutBatchProposal = defineProposalKind({
  kind: PAYOUT_BATCH,
  title: "Pay the month's creators",
  payload: PayoutBatchPayload,
  summary: (batch, { currency }) => payoutBatchSummary(batch, currency),
  admit: async ({ db }, projectId) => {
    if (projectId === null) return "a batch belongs to a project";
    return (await proposals.waitingOf(db, projectId, PAYOUT_BATCH))
      ? "a batch of this project already waits on the owner"
      : null;
  },
  approval: ({ payload: batch }, { note }) => batchNoteRefusal(batch, note),
  apply: async ({ db: tx, note }, proposal) => {
    const { payload } = proposal;
    if (proposal.projectId === null) throw new Error("a batch belongs to a project");
    const refused = batchNoteRefusal(payload, note);
    if (refused !== null) throw new Error(refused);
    const lines = new Map(
      (
        await money.byIds(
          tx,
          payload.payouts.flatMap((p) => p.lineIds),
        )
      ).map((line) => [line.id, line]),
    );
    const sum = (ids: readonly string[], payment: boolean) =>
      ids.reduce((total, id) => {
        const line = lines.get(id);
        return line && isPayment(line.type) === payment ? total + line.amountCents : total;
      }, 0);
    await payouts.approveBatch(tx, {
      projectId: proposal.projectId,
      proposalId: proposal.id,
      period: payload.period,
      payouts: payload.payouts.map((p) => ({
        creatorId: p.creatorId,
        amountCents: p.amountCents,
        paymentMethod: p.paymentMethod,
        lineIds: p.lineIds,
        paymentsCents: sum(p.lineIds, true),
        refundsCents: sum(p.lineIds, false),
      })),
    });
    return { ref: payload.period };
  },
  after: async ({ queue }, proposal) => {
    if (proposal.projectId !== null) await queue.sendPayouts(proposal.projectId);
  },
});
