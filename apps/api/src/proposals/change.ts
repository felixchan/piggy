import { NewChange } from "@piggy/core";
import { changes } from "@piggy/db";
import { defineProposalKind } from "./kind.ts";

/**
 * Recording a Change on a project: its day, kind, title and note.
 * Approving records it, pointing back at the proposal by `ref`, and the
 * proposal's own `ref` is the change.
 */
export const changeProposal = defineProposalKind({
  kind: "change",
  title: "Record a change",
  payload: NewChange,
  summary: (change) => `${change.day} · ${change.kind}: ${change.title}`,
  apply: async ({ db }, proposal) => {
    if (proposal.projectId === null) throw new Error("a change belongs to a project");
    const made = await changes.record(db, proposal.projectId, {
      ...proposal.payload,
      ref: proposal.id,
    });
    return { ref: made.id };
  },
});
