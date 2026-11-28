import { changeProposalView } from "./change.tsx";
import { dealProposalView } from "./deal.tsx";
import { payoutBatchProposalView } from "./payout-batch.tsx";
import { pitchProposalView } from "./pitch.tsx";
import { type ProposalView, rawView } from "./view.tsx";

/** Each proposal kind's view, by kind: the console's side of the api's kinds registry. */
const views: Record<string, ProposalView> = {
  change: changeProposalView,
  deal: dealProposalView,
  payout_batch: payoutBatchProposalView,
  pitch: pitchProposalView,
};

export const hasProposalView = (kind: string): boolean => kind in views;

/** A kind's view, or the payload as it came for a kind with none. */
export const proposalViewOf = (kind: string): ProposalView => views[kind] ?? rawView;
