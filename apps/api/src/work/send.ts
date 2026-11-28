import type { Agent, Project, Proposal } from "@piggy/db";
import type { OutreachDraft, PitchPayload } from "@piggy/outreach";
import { pitchProposal } from "../proposals/pitch.ts";
import type { Services } from "../services.ts";
import { programOf, type Refusal } from "./creators.ts";
import { prepareDraft, queueDraft } from "./outreach.ts";
import { propose } from "./proposals.ts";

/**
 * **`outreach.send`'s work:** a pitch waits on the owner as a `pitch`
 * proposal while the program's `pitchReviews` is above zero, after the rules have let it through; any other draft, and every
 * pitch after that, is queued as the rules allow (`queueDraft`).
 */
type Queued = Exclude<Awaited<ReturnType<typeof queueDraft>>, Refusal>;

/** What writing came to: queued, waiting on the owner, or refused in one line. */
export type Sent =
  | { queued: Queued; proposal: null }
  | { queued: null; proposal: Proposal }
  | Refusal;

export const sendDraft = async (
  services: Services,
  project: Pick<Project, "id" | "name" | "context">,
  agent: Agent,
  draft: OutreachDraft,
): Promise<Sent> => {
  const { pitchReviews } = await programOf(services.db, project);
  if (draft.kind !== "pitch" || pitchReviews === 0) {
    const queued = await queueDraft(services, project, agent, draft);
    return "refused" in queued ? queued : { queued, proposal: null };
  }
  const ready = await prepareDraft(services, project, agent, draft);
  if ("refused" in ready) return ready;
  const proposed = await propose(services, {
    agent,
    kind: pitchProposal,
    projectId: project.id,
    payload: {
      creatorId: ready.creator.id,
      creatorName: ready.creator.name,
      subject: ready.values.subject,
      body: draft.body,
    } satisfies PitchPayload,
  });
  return "refused" in proposed ? proposed : { queued: null, proposal: proposed.proposal };
};
