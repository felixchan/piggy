import {
  ChannelMeasurement,
  CreatorNote,
  CreatorStage,
  CreatorUpdate,
  DealPayload,
  FreePeriod,
  NewCreator,
  NewPost,
  NewPostCheck,
} from "@piggy/creators";
import { creators } from "@piggy/db";
import { z } from "zod";
import { dealProposal } from "../../proposals/index.ts";
import {
  addCreator,
  checkPost,
  creatorList,
  creatorPage,
  measureChannel,
  moveCreator,
  noteCreator,
  programView,
  type Refusal,
  recordPost,
  updateCreator,
} from "../../work/creators.ts";
import { propose } from "../../work/proposals.ts";
import {
  ChannelOut,
  CodeOut,
  CreatorCountsOut,
  CreatorListedOut,
  CreatorOut,
  DealOut,
  DealStatusOut,
  HoldOut,
  MeasurementOut,
  NoteOut,
  PostCheckOut,
  PostOut,
  ProgramOut,
  ProposalOut,
} from "../outputs.ts";
import { defineDoorTool, ProjectSlug, Refused, reads, writes } from "../tool.ts";

const OneProject = z.object({ project: ProjectSlug });
const CreatorId = z.uuid().describe("A creator's id, from creators.list.");

/** A work function's answer, or its refusal thrown as the door's one line. */
const orRefused = <T extends object>(answer: T | Refusal): Exclude<T, Refusal> => {
  if ("refused" in answer && typeof answer.refused === "string") throw new Refused(answer.refused);
  return answer as Exclude<T, Refusal>;
};

export const programGet = defineDoorTool({
  name: "program.get",
  title: "The creator program",
  description:
    "A project's creator program: the menu a deal is proposed from (the share, the window, the free period and the guaranteed fees), the territories its offer is made in, and whether its Apple offer is live, inside which every creator gets a code of their own word. What an agent needs to pitch.",
  scope: "read",
  input: OneProject,
  output: z.object({ program: ProgramOut }),
  annotations: reads,
  run: async ({ db }, call, { project }) => {
    const { program, offer, currency } = await programView(db, await call.project(project));
    return {
      program: {
        enabled: program.enabled,
        currency,
        menu: {
          shareBps: program.shareBps,
          windowMonths: program.windowMonths,
          freePeriod: program.freePeriod,
          feeMenuCents: program.feeMenuCents,
        },
        territories: program.territories,
        androidOfferTag: program.androidOfferTag,
        offer: { status: offer.status, waits: offer.waits },
      },
    };
  },
});

export const creatorsList = defineDoorTool({
  name: "creators.list",
  title: "Creators",
  description:
    "A project's creators, oldest first, or those in some stages: each with their channels, their deal's and code's status, and their counts. Counts only, never a subscriber.",
  scope: "read",
  input: OneProject.extend({
    stages: z.array(CreatorStage).min(1).optional().describe("Only the creators in these stages."),
  }),
  output: z.object({ creators: z.array(CreatorListedOut) }),
  annotations: reads,
  run: async ({ db }, call, { project, stages }) => ({
    creators: (await creatorList(db, await call.project(project), stages)).map((row) => ({
      ...row,
      dealStatus: row.deal?.status ?? null,
      codeStatus: row.code?.status ?? null,
    })),
  }),
});

export const creatorsGet = defineDoorTool({
  name: "creators.get",
  title: "A creator",
  description:
    "One creator: their channels, notes, deal and code (their word inside the program's Apple offer, and why it waits while it does), and what they have brought: redemptions, trials, paying subscribers and earned cents. Counts only, never a subscriber.",
  scope: "read",
  input: OneProject.extend({ id: CreatorId }),
  output: z.object({
    creator: CreatorOut,
    channels: z.array(ChannelOut),
    notes: z.array(NoteOut),
    deal: DealOut.nullable(),
    code: CodeOut.nullable(),
    counts: CreatorCountsOut,
  }),
  annotations: reads,
  run: async ({ db }, call, { project, id }) => {
    const page = await creatorPage(db, await call.project(project), id);
    if (!page) throw new Refused("no such creator in this project");
    const { currency } = page;
    return {
      ...page,
      deal: page.deal && { ...page.deal, currency },
      counts: { ...page.money.counts, earnedCents: page.money.standing.earnedCents, currency },
    };
  },
});

export const creatorsAdd = defineDoorTool({
  name: "creators.add",
  title: "Add a creator",
  description:
    "Adds a candidate: their name, country, business email and the page it was published on, and their channels with a first measurement each. A creator already here by any of the handles is refused, naming them.",
  scope: "creators",
  cap: "creators.add",
  input: NewCreator.extend({ project: ProjectSlug }),
  output: z.object({ creator: CreatorOut }),
  annotations: writes,
  run: async ({ db }, call, { project, ...values }) => {
    const { creator } = orRefused(
      await addCreator(db, await call.project(project), values, call.agent.id),
    );
    call.made(creator.id);
    return { creator };
  },
});

export const creatorsUpdate = defineDoorTool({
  name: "creators.update",
  title: "Change a creator",
  description:
    "Changes a creator's name, email, the page it was published on, or country. Never their stage, word or money.",
  scope: "creators",
  input: CreatorUpdate.extend({ project: ProjectSlug, id: CreatorId }),
  output: z.object({ creator: CreatorOut }),
  annotations: writes,
  run: async ({ db }, call, { project, id, ...changes }) => {
    const { creator } = orRefused(
      await updateCreator(db, await call.project(project), id, changes),
    );
    call.made(creator.id);
    return { creator };
  },
});

export const creatorsNote = defineDoorTool({
  name: "creators.note",
  title: "Note on a creator",
  description: "Writes a note on a creator: what was found, said or agreed.",
  scope: "creators",
  input: CreatorNote.extend({ project: ProjectSlug, id: CreatorId }),
  output: z.object({ note: NoteOut }),
  annotations: writes,
  run: async ({ db }, call, { project, id, body }) => {
    const { note } = orRefused(
      await noteCreator(db, await call.project(project), id, body, call.agent.id),
    );
    call.made(note.id);
    return { note };
  },
});

export const channelsMeasure = defineDoorTool({
  name: "channels.measure",
  title: "Measure a channel",
  description:
    "Records a measurement of one of a creator's channels: its followers, engagement as a fraction, and its audience's countries. Each is kept, so growth can be read later.",
  scope: "creators",
  input: ChannelMeasurement.extend({
    project: ProjectSlug,
    channelId: z.uuid().describe("A channel's id, from creators.get."),
  }),
  output: z.object({ measurement: MeasurementOut }),
  annotations: writes,
  run: async ({ db }, call, { project, channelId, ...measured }) => {
    const { measurement } = orRefused(
      await measureChannel(db, await call.project(project), channelId, measured, call.agent.id),
    );
    call.made(measurement.id);
    return { measurement };
  },
});

export const creatorsMove = defineDoorTool({
  name: "creators.move",
  title: "Move a creator",
  description:
    "Moves a creator to another stage, as the stage table allows: candidate, contacted, replied, agreed; paused or ended; declined or opted_out from any open stage; not_a_fit from candidate, for one looked at and passed over (note why with creators.note). Never into active: only an approved deal does that.",
  scope: "creators",
  input: OneProject.extend({ id: CreatorId, stage: CreatorStage }),
  output: z.object({ creator: CreatorOut }),
  annotations: writes,
  run: async ({ db }, call, { project, id, stage }) => {
    const { creator } = orRefused(await moveCreator(db, await call.project(project), id, stage));
    call.made(creator.id);
    return { creator };
  },
});

export const dealsPropose = defineDoorTool({
  name: "deals.propose",
  title: "Propose a deal",
  description:
    "Proposes a deal with a creator who has agreed: from the program's menu only (program.get). The share, window and free period are the program's own unless given; the fee is none or one of the menu's. The creator chooses their own code word (MAYA) on the portal after signing. A deal off the menu is refused, with the menu. The owner approves it on the console; once the creator signs, their code is made inside the program's Apple offer.",
  scope: "propose",
  cap: "proposals.make",
  input: z.object({
    project: ProjectSlug,
    creatorId: CreatorId,
    shareBps: DealPayload.shape.shareBps.optional(),
    windowMonths: DealPayload.shape.windowMonths.optional(),
    freePeriod: FreePeriod.optional(),
    feeCents: DealPayload.shape.feeCents
      .default(null)
      .describe("A guaranteed fee in cents from the menu, or null for none."),
  }),
  output: z.object({ proposal: ProposalOut }),
  annotations: writes,
  run: async (services, call, { project: slug, creatorId, ...terms }) => {
    const project = await call.project(slug);
    const [{ program }, creator] = await Promise.all([
      programView(services.db, project),
      creators.get(services.db, project.id, creatorId),
    ]);
    if (!creator) throw new Refused("no such creator in this project");
    const { proposal } = orRefused(
      await propose(services, {
        agent: call.agent,
        kind: dealProposal,
        projectId: project.id,
        payload: {
          creatorId,
          creatorName: creator.name,
          shareBps: terms.shareBps ?? program.shareBps,
          windowMonths: terms.windowMonths ?? program.windowMonths,
          freePeriod: terms.freePeriod ?? program.freePeriod,
          feeCents: terms.feeCents,
        },
      }),
    );
    call.made(proposal.id);
    return { proposal };
  },
});

export const dealsStatus = defineDoorTool({
  name: "deals.status",
  title: "My deals",
  description:
    "The deals this agent proposed in a project that the owner approved, newest first: each creator, the deal's status and its code's status. Nothing about money.",
  scope: "propose",
  input: OneProject,
  output: z.object({ deals: z.array(DealStatusOut) }),
  annotations: reads,
  run: async ({ db }, call, { project }) => ({
    deals: await creators.dealsProposedBy(db, (await call.project(project)).id, call.agent.id),
  }),
});

export const postsAdd = defineDoorTool({
  name: "posts.add",
  title: "Record a post",
  description:
    "Records a creator's post: where and when. It becomes a change of kind post on the project, so its lift is read, and Piggy asks for its checks: at 24 hours, at 7 days, then monthly.",
  scope: "creators",
  cap: "posts.add",
  input: NewPost.extend({ project: ProjectSlug }),
  output: z.object({ post: PostOut }),
  annotations: writes,
  run: async ({ db }, call, { project, ...values }) => {
    const { post } = orRefused(
      await recordPost(db, await call.project(project), values, call.agent.id),
    );
    call.made(post.id);
    return { post };
  },
});

export const postsCheck = defineDoorTool({
  name: "posts.check",
  title: "Check a post",
  description:
    "Records a check of a post: whether it carries its disclosure, whether its claims are ones the playbook allows, a note and the evidence. A post without its disclosure holds the creator's payouts until a check finds it.",
  scope: "creators",
  input: NewPostCheck.extend({ project: ProjectSlug }),
  output: z.object({ check: PostCheckOut, hold: HoldOut.nullable() }),
  annotations: writes,
  run: async ({ db }, call, { project, ...values }) => {
    const checked = orRefused(
      await checkPost(db, await call.project(project), values, call.agent.id),
    );
    call.made(checked.check.id);
    return checked;
  },
});
