import {
  DEAL_STAGE,
  DEALING_STAGE,
  DealChanges,
  DealPayload,
  dealLine,
  menuRefusal,
} from "@piggy/creators";
import { codes, creators, projects } from "@piggy/db";
import { inviteTask } from "../work/invitations.ts";
import { defineProposalKind } from "./kind.ts";

/**
 * **A deal with a creator**: the share, the window, the
 * free period and any fee, held to the program's menu when an agent
 * proposes it; the owner may change the numbers on approval. Approving, in
 * its one transaction, records the deal, moves the creator to `active`,
 * queues their code inside the program's Apple offer (made once they sign
 * and choose their word), and makes their invitation, with the
 * `invite` rule's task for an agent to send it in their thread. Once committed, the worker is asked to make the code and to settle
 * the project's creators;
 * no outside call runs inside the approval.
 */
export const dealProposal = defineProposalKind({
  kind: "deal",
  title: "Make a deal with a creator",
  payload: DealPayload,
  changes: DealChanges,
  summary: (deal, { currency }) => `${deal.creatorName}: ${dealLine(deal, currency)}`,
  admit: async ({ db }, projectId, deal) => {
    const project = projectId === null ? undefined : await projects.byId(db, projectId);
    if (!project) return "a deal belongs to a project";
    const creator = await creators.get(db, project.id, deal.creatorId);
    if (!creator) return "no such creator in this project";
    if (creator.stage !== DEALING_STAGE) {
      return `a deal is proposed once a creator has agreed; ${creator.name} is ${creator.stage}`;
    }
    if (await creators.runningDeal(db, creator.id)) return `${creator.name} already has a deal`;
    return menuRefusal(await creators.program(db, project.id, project.context.countries), deal);
  },
  apply: async ({ db: tx, references }, proposal) => {
    const { payload } = proposal;
    if (proposal.projectId === null) throw new Error("a deal belongs to a project");
    const creator = await creators.get(tx, proposal.projectId, payload.creatorId);
    if (!creator) throw new Error("no such creator in this project");
    if (creator.stage !== DEALING_STAGE) {
      throw new Error(`${creator.name} is ${creator.stage}, no longer agreed`);
    }
    if (await creators.runningDeal(tx, creator.id)) {
      throw new Error(`${creator.name} already has a deal`);
    }
    const deal = await creators.recordDeal(tx, {
      creatorId: creator.id,
      proposalId: proposal.id,
      shareBps: payload.shareBps,
      windowMonths: payload.windowMonths,
      freePeriod: payload.freePeriod,
      feeCents: payload.feeCents,
    });
    if (!(await creators.move(tx, creator.id, DEALING_STAGE, DEAL_STAGE))) {
      throw new Error(`${creator.name} moved while the deal was approved`);
    }
    await codes.queue(tx, { dealId: deal.id, projectId: proposal.projectId });
    const project = await projects.byId(tx, proposal.projectId);
    if (!project) throw new Error("no such project");
    const program = await creators.program(tx, project.id, project.context.countries);
    await inviteTask(tx, { references }, { projectId: project.id, program, creator, deal });
    return { ref: deal.id };
  },
  after: async ({ queue }, proposal) => {
    if (proposal.projectId === null) return;
    await queue.sendCodes(proposal.projectId);
    await queue.sendSettle(proposal.projectId);
  },
});
