import { agents, creators, type Database, projects, proposals, type Transaction } from "@piggy/db";
import { PitchPayload } from "@piggy/outreach";
import { prepareDraft, queueDraft } from "../work/outreach.ts";
import { defineProposalKind } from "./kind.ts";

/** The project and the agent a pitch is queued for: what the outbox needs besides the draft. */
const partiesOf = async (
  db: Database | Transaction,
  proposal: { projectId: string | null; proposedBy: string | null },
) => {
  const project =
    proposal.projectId === null ? undefined : await projects.byId(db, proposal.projectId);
  const [agent] = proposal.proposedBy === null ? [] : await agents.byIds(db, [proposal.proposedBy]);
  if (!project || !agent)
    throw new Error("a pitch belongs to a project and the agent who wrote it");
  return { project, agent };
};

/**
 * **A pitch waiting on the owner**: while the program's
 * `pitchReviews` is above zero, `outreach.send` makes one instead of
 * queueing, once the send rules have let the draft through. One waits per
 * creator. Approving runs the rules again first (a refusal today leaves it
 * waiting, with the rule's sentence), then queues the pitch exactly as
 * `outreach.send` would, and counts `pitchReviews` down by one, in the
 * approval's transaction. Declining sends the owner's note back to the agent,
 * through `proposals.get`.
 */
export const pitchProposal = defineProposalKind({
  kind: "pitch",
  title: "Send a pitch",
  payload: PitchPayload,
  summary: (pitch) => `Pitch to ${pitch.creatorName}: ${pitch.subject}`,
  admit: async ({ db }, projectId, pitch) =>
    projectId !== null &&
    (await proposals.waitingWith(db, projectId, "pitch", "creatorId", pitch.creatorId)).length > 0
      ? `a pitch to ${pitch.creatorName} already waits on the owner`
      : null,
  approval: async (proposal, _decision, services) => {
    const { project, agent } = await partiesOf(services.db, proposal);
    const ready = await prepareDraft(services, project, agent, {
      kind: "pitch",
      ...proposal.payload,
    });
    return "refused" in ready ? ready.refused : null;
  },
  apply: async (services, proposal) => {
    const { project, agent } = await partiesOf(services.db, proposal);
    const queued = await queueDraft(services, project, agent, {
      kind: "pitch",
      ...proposal.payload,
    });
    if ("refused" in queued) throw new Error(queued.refused);
    await creators.countDownPitchReviews(services.db, project.id);
    return { ref: queued.message.id };
  },
});
