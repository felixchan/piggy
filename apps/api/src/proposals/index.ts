import { changeProposal } from "./change.ts";
import { dealProposal } from "./deal.ts";
import type { AnyProposalKind } from "./kind.ts";
import { payoutBatchProposal } from "./payout-batch.ts";
import { pitchProposal } from "./pitch.ts";

export {
  type AfterServices,
  type AnyProposalKind,
  type ApplyServices,
  defineProposalKind,
} from "./kind.ts";

/**
 * The one list of proposal kinds. A new kind is its file here, one line
 * below, and its view in the console's table; nothing else changes.
 */
export const proposalKinds: readonly AnyProposalKind[] = [
  changeProposal,
  dealProposal,
  payoutBatchProposal,
  pitchProposal,
];

const byKind = new Map(proposalKinds.map((kind) => [kind.kind, kind]));

export const getProposalKind = (kind: string): AnyProposalKind | undefined => byKind.get(kind);

export { changeProposal, dealProposal, payoutBatchProposal, pitchProposal };
