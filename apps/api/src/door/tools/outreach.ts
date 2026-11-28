import { OutreachDraft, ReplyClass } from "@piggy/outreach";
import { z } from "zod";
import { classifyReply, threadPage } from "../../work/outreach.ts";
import { sendDraft } from "../../work/send.ts";
import { CreatorOut, MessageOut, PlaybookFileOut, ProposalOut, ThreadOut } from "../outputs.ts";
import { playbookFiles, readPlaybook } from "../playbooks.ts";
import { defineDoorTool, ProjectSlug, Refused, reads, writes } from "../tool.ts";

export const outreachSend = defineDoorTool({
  name: "outreach.send",
  title: "Write to a creator",
  description:
    "Writes to a creator through the project's mailbox: a pitch (with its subject), a follow-up, or a reply on their thread. Piggy runs its send rules first (a published address, the territories, the suppression list, the stage, the thread, follow-ups, the unsubscribe, the caps, the mailbox) and refuses with the first that fails. It adds the first line saying it's AI, the footer and the unsubscribe itself: never write them. The message waits for the creator's sending window; the answer says when it goes. While the program has pitches to review, a pitch waits on the owner as a proposal instead (proposals.get says when the owner decides, with their note); follow-ups and replies never wait. Read the playbook first (playbook.read).",
  scope: "outreach",
  cap: "outreach.send",
  input: OutreachDraft.extend({ project: ProjectSlug }),
  output: z.object({
    queued: z
      .object({
        message: MessageOut,
        thread: ThreadOut,
        goesAt: z.string().describe("When it goes, as an ISO time: the recipient's next window."),
        zone: z.string().describe("The recipient's time zone the window was read in."),
      })
      .nullable()
      .describe("The message, queued; null while it waits on the owner."),
    proposal: ProposalOut.nullable().describe(
      "The pitch, waiting on the owner while the program has pitches to review; null when queued.",
    ),
  }),
  annotations: writes,
  run: async (services, call, { project: slug, ...draft }) => {
    const project = await call.project(slug);
    const sent = await sendDraft(services, project, call.agent, draft);
    if ("refused" in sent) throw new Refused(sent.refused);
    call.made(sent.queued ? sent.queued.message.id : sent.proposal.id);
    return {
      queued: sent.queued && { ...sent.queued, goesAt: sent.queued.goesAt.toISOString() },
      proposal: sent.proposal,
    };
  },
});

export const outreachClassify = defineDoorTool({
  name: "outreach.classify",
  title: "Sort a reply",
  description:
    "Sorts a creator's reply (from an answer task): interested, question, later or not_interested. Not interested suppresses the address for good and moves them to Declined. Interested moves them to Agreed only with agreed: true, when they said yes to the deal; deals.propose needs that.",
  scope: "outreach",
  input: z.object({
    project: ProjectSlug,
    messageId: z.uuid().describe("The reply's id, from the answer task or outreach.thread."),
    class: ReplyClass,
    agreed: z
      .boolean()
      .default(false)
      .describe("True only when the creator said yes to the offer: they move to Agreed."),
  }),
  output: z.object({
    message: MessageOut,
    creator: CreatorOut.pick({ id: true, stage: true }),
  }),
  annotations: writes,
  run: async ({ db }, call, { project: slug, ...values }) => {
    const sorted = await classifyReply(db, await call.project(slug), values);
    if ("refused" in sorted) throw new Refused(sorted.refused);
    call.made(sorted.message.id);
    return sorted;
  },
});

export const outreachThread = defineDoorTool({
  name: "outreach.thread",
  title: "A thread",
  description:
    "A thread with a creator: its messages in order, Piggy's as they went (first line and footer included) and the creator's as they came. What an agent reads before it answers.",
  scope: "read",
  input: z.object({
    project: ProjectSlug,
    id: z.uuid().describe("A thread's id, from an answer or follow_up task's payload."),
  }),
  output: z.object({
    thread: ThreadOut,
    creator: CreatorOut.pick({ id: true, name: true, stage: true, country: true }).nullable(),
    messages: z.array(MessageOut),
  }),
  annotations: reads,
  run: async ({ db }, call, { project: slug, id }) => {
    const page = await threadPage(db, await call.project(slug), id);
    if (!page) throw new Refused("no such thread in this project");
    return page;
  },
});

export const playbookRead = defineDoorTool({
  name: "playbook.read",
  title: "The playbook",
  description:
    "A project's playbook, which steers the agents: with no file, the list of its files; with one, its text. The same files are this server's resources (playbook://<project>/<file>). Read it before writing to a creator.",
  scope: "read",
  input: z.object({
    project: ProjectSlug,
    file: z.string().optional().describe("A file's name from the list, such as the-pitch.md."),
  }),
  output: z.object({
    files: z.array(PlaybookFileOut),
    text: z.string().nullable(),
  }),
  annotations: reads,
  run: async ({ playbooks }, call, { project: slug, file }) => {
    const project = await call.project(slug);
    const files = await playbookFiles(playbooks, project.slug);
    if (file === undefined) return { files, text: null };
    const text = await readPlaybook(playbooks, project.slug, file);
    if (text === undefined) throw new Refused(`no file "${file}" in ${project.slug}'s playbook`);
    return { files, text };
  },
});
