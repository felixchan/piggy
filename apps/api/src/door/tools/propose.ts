import { NewChange } from "@piggy/core";
import { proposals } from "@piggy/db";
import { ProposalStatus } from "@piggy/door";
import { z } from "zod";
import { changeProposal } from "../../proposals/index.ts";
import { propose } from "../../work/proposals.ts";
import { ProposalOut } from "../outputs.ts";
import { defineDoorTool, ProjectSlug, Refused, reads, writes } from "../tool.ts";

export const changesPropose = defineDoorTool({
  name: "changes.propose",
  title: "Propose a change",
  description:
    "Proposes recording a change on a project: its day, kind, title and note. The owner approves or declines it on the console; approving records it. Read where it stands with proposals.get.",
  scope: "propose",
  cap: "proposals.make",
  input: NewChange.extend({ project: ProjectSlug }),
  output: z.object({ proposal: ProposalOut }),
  annotations: writes,
  run: async (services, call, { project, ...change }) => {
    const proposed = await propose(services, {
      agent: call.agent,
      kind: changeProposal,
      projectId: (await call.project(project)).id,
      payload: change,
    });
    if ("refused" in proposed) throw new Refused(proposed.refused);
    call.made(proposed.proposal.id);
    return proposed;
  },
});

export const proposalsGet = defineDoorTool({
  name: "proposals.get",
  title: "A proposal",
  description:
    "One of this agent's own proposals: waiting, approved (with what it made), declined (with the owner's note), expired, or failed (with why).",
  scope: "propose",
  input: z.object({ id: z.uuid() }),
  output: z.object({ proposal: ProposalOut }),
  annotations: reads,
  run: async ({ db }, { agent }, { id }) => {
    const proposal = await proposals.get(db, id);
    if (proposal?.proposedBy !== agent.id) throw new Refused("no such proposal of this agent's");
    return { proposal };
  },
});

export const proposalsList = defineDoorTool({
  name: "proposals.list",
  title: "My proposals",
  description: "This agent's own proposals, newest first, or those of one status.",
  scope: "propose",
  input: z.object({ status: ProposalStatus.optional() }),
  output: z.object({ proposals: z.array(ProposalOut) }),
  annotations: reads,
  run: async ({ db }, { agent }, { status }) => ({
    proposals: await proposals.list(db, { proposedBy: agent.id, status }),
  }),
});
