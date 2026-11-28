import { invitationOwner, invitationPath, type ProgramSettings, portalUrl } from "@piggy/creators";
import {
  type Creator,
  creators,
  type Database,
  type Deal,
  emails,
  type Project,
  portal,
  type Queue,
  type Transaction,
  tasks,
} from "@piggy/db";
import { taskRules } from "@piggy/door";
import { emailKey } from "@piggy/mail";
import type { Services } from "../services.ts";
import type { Refusal } from "./creators.ts";
import { programOf } from "./creators.ts";

type Signer = Pick<Services, "references">;

/**
 * **A creator's invitation**: a signed link to the program's
 * creators' host, for one deal. It signs no one in: it opens the sign-in
 * page for the creator it names, which sends its link to the email on
 * their record. Null while the program has no creators' host.
 */
export const invitationUrl = (
  { references }: Signer,
  program: Pick<ProgramSettings, "creatorsHost">,
  projectId: string,
  dealId: string,
): string | null =>
  program.creatorsHost === null
    ? null
    : portalUrl(
        program.creatorsHost,
        invitationPath(references.sign(invitationOwner(projectId), dealId)),
      );

/**
 * **The `invite` rule's task,** made once per deal inside its approval's
 * transaction: an agent sends the creator their invitation in their
 * thread. Without a creators' host, the task says to set one first.
 */
export const inviteTask = async (
  tx: Transaction,
  signer: Signer,
  values: { projectId: string; program: ProgramSettings; creator: Creator; deal: Deal },
) => {
  const rule = taskRules.invite;
  const { projectId, program, creator, deal } = values;
  const link = invitationUrl(signer, program, projectId, deal.id);
  return tasks.createOnce(tx, {
    projectId,
    kind: rule.kind,
    title: `Send ${creator.name} their invitation`,
    body:
      link === null
        ? `${creator.name}'s deal is approved, but the program has no creators' host yet. Ask the owner to set it on the Program page; their invitation's link is then on their page.`
        : `${creator.name}'s deal is approved. Reply in their thread (outreach.send, kind reply) with their invitation, which opens their page: they read and sign the agreement there, then set up their payouts.\n${link}`,
    payload: { creator: creator.id, deal: deal.id },
    assignee: null,
    dueAt: null,
    createdBy: "invite",
    ruleKey: `invite:${deal.id}`,
  });
};

/**
 * **A creator's invitation and signature, for their page:** the link to
 * copy, and whether and when their running deal was signed, under which
 * version.
 */
export const invitationView = async (
  db: Database,
  signer: Signer,
  project: Pick<Project, "id" | "context">,
  deal: Deal | null,
) => {
  if (deal === null) return null;
  const [program, signed, sent] = await Promise.all([
    programOf(db, project),
    portal.acceptance(db, deal.id),
    emails.byKey(db, emailKey("invitation", deal.id)),
  ]);
  return {
    url: invitationUrl(signer, program, project.id, deal.id),
    signed: signed ? { at: signed.acceptedAt, version: signed.version } : null,
    emailed: sent ? { at: sent.createdAt, status: sent.status } : null,
  };
};

/**
 * **"Send the invitation by email"** (the owner's, from the creator's page):
 * the invitation written in the app's name and queued once per deal, then
 * sent by the worker through the project's SES. Refused for a
 * creator with no email or no running deal, a deal already signed, or a
 * program with no creators' host.
 */
export const emailInvitation = async (
  { db, queue, references }: { db: Database; queue: Pick<Queue, "wake"> } & Signer,
  project: Pick<Project, "id" | "name" | "context" | "theme">,
  creatorId: string,
): Promise<{ queued: true } | Refusal> => {
  const creator = await creators.get(db, project.id, creatorId);
  if (!creator) return { refused: "no such creator in this project" };
  if (creator.email === null) return { refused: `${creator.name} has no email to send it to` };
  const deal = await creators.runningDeal(db, creator.id);
  if (!deal) return { refused: `${creator.name} has no deal running` };
  if (deal.acceptedAt !== null) return { refused: `${creator.name} has signed already` };
  const program = await programOf(db, project);
  const link = invitationUrl({ references }, program, project.id, deal.id);
  if (link === null) return { refused: "set the creators' host on the Program page first" };
  const queued = await emails.write(db, {
    project,
    kind: "invitation",
    ref: deal.id,
    creatorId: creator.id,
    to: creator.email,
    data: { app: project.name, name: creator.name, link },
  });
  if (!queued) return { refused: `${creator.name}'s invitation was emailed already` };
  await queue.wake("emailsSend", project.id);
  return { queued: true };
};
