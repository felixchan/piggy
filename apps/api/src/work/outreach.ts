import { randomUUID } from "node:crypto";
import { GmailSettings } from "@piggy/connector-gmail";
import { canMove, linkHostsOf, moveRefusal } from "@piggy/creators";
import {
  type Agent,
  creators,
  type Database,
  outreach,
  type Project,
  projects,
  connections as stored,
  type Transaction,
} from "@piggy/db";
import {
  capDayOf,
  composeBody,
  dayCap,
  daysSinceFirst,
  messageIdFor,
  nextWindow,
  type OutreachDraft,
  type ReplyClass,
  replyClasses,
  type SendFacts,
  sendRefusal,
  zoneOf,
} from "@piggy/outreach";
import { capUse } from "../door/caps.ts";
import type { Services } from "../services.ts";
import type { Refusal } from "./creators.ts";
import { programOf } from "./creators.ts";

/** What the unsubscribe reference of a project's message is signed for. */
export const unsubscribeOwner = (projectId: string) => `${projectId}/unsubscribe`;

/**
 * A project's mailbox as the outbox reads it: its connection (status and
 * id), its settings when they parse, and whether it is paused.
 */
export const mailboxOf = async (db: Database | Transaction, projectId: string) => {
  const connection = await stored.get(db, projectId, "gmail");
  if (!connection) return null;
  const settings = GmailSettings.safeParse(connection.settings);
  const state = await outreach.mailboxState(db, connection.id);
  return {
    connection,
    settings: settings.success ? settings.data : null,
    paused: state?.pausedAt != null,
    pausedAt: state?.pausedAt ?? null,
    pausedReason: state?.pausedReason ?? null,
    readAt: state?.readAt ?? null,
  };
};

/** A thread's subject for a later message: the thread's, as Gmail threads by it. */
const replySubject = (subject: string) => (/^re:/i.test(subject) ? subject : `Re: ${subject}`);

/** The day's cap of a mailbox at a moment, and how many go that day: what the `cap` rule reads. */
export const dayOf = async (
  db: Database | Transaction,
  connectionId: string | null,
  program: Awaited<ReturnType<typeof programOf>>,
  at: Date,
) => {
  const first = connectionId === null ? null : await outreach.firstSentAt(db, connectionId);
  const rampDay = daysSinceFirst(first, at);
  const { from, until } = capDayOf(at);
  return {
    at,
    rampDay,
    firstSentAt: first,
    cap: dayCap(program.outreachRamp, program.outreachDailyCap, rampDay),
    sends: connectionId === null ? 0 : await outreach.sendsBetween(db, connectionId, from, until),
  };
};

/** A refusal, typed as one, so a caller tells it from what is ready by `"refused" in`. */
const refuse = (sentence: string): Refusal => ({ refused: sentence });

/** What the outbox needs beyond its database: where its links point, and how they are signed. */
export type Outbox = Pick<Services, "pagesUrl" | "references"> & { db: Database | Transaction };

/**
 * **A draft made ready to queue, or refused:** the send rules run in
 * order, refusing with the first that fails; then the message composed
 * (Piggy's first line, the agent's words, the footer, the unsubscribe),
 * for the recipient's next window, on the creator's thread or on the one a
 * pitch opens. Nothing is written.
 */
export const prepareDraft = async (
  outbox: Outbox,
  project: Pick<Project, "id" | "name" | "context">,
  agent: Agent,
  draft: OutreachDraft,
  now = new Date(),
) => {
  const { db } = outbox;
  const creator = await creators.get(db, project.id, draft.creatorId);
  if (!creator) return refuse("no such creator in this project");
  const [program, mailbox, thread] = await Promise.all([
    programOf(db, project),
    mailboxOf(db, project.id),
    outreach.latestThread(db, creator.id),
  ]);
  const goesAt = nextWindow(now, zoneOf(creator.country), program.outreachWindow);
  const connectionId = mailbox?.connection.id ?? null;
  const [threadFacts, day, agentCap, suppressed] = await Promise.all([
    thread ? outreach.threadFacts(db, thread.id) : null,
    dayOf(db, connectionId, program, goesAt),
    capUse(db, agent, "outreach.send", now),
    creator.email === null ? false : outreach.isSuppressed(db, project.id, creator.email),
  ]);
  const facts: SendFacts = {
    kind: draft.kind,
    creator,
    territories: program.territories,
    stage: creator.stage,
    suppressed,
    thread: thread && threadFacts ? { status: thread.status, ...threadFacts } : null,
    now,
    followUpDays: program.followUpDays,
    maxFollowUps: program.maxFollowUps,
    unsubscribeBase: outbox.pagesUrl,
    day,
    agent: { used: agentCap.used, limit: agentCap.limit },
    mailbox: mailbox && {
      status: mailbox.settings === null ? "failing" : mailbox.connection.status,
      paused: mailbox.paused,
    },
  };
  const refusal = sendRefusal(facts);
  if (refusal) return refuse(refusal.sentence);
  // The rules passed: the address, the mailbox's settings and Piggy's own address are there.
  const address = creator.email as string;
  const settings = mailbox?.settings as GmailSettings;
  const pagesUrl = outbox.pagesUrl as string;

  const subject = thread ? replySubject(thread.subject) : draft.subject;
  if (subject === undefined) return refuse("a pitch needs its subject");
  const id = randomUUID();
  const unsubscribeUrl = new URL(
    `/u/${outbox.references.sign(unsubscribeOwner(project.id), id)}`,
    pagesUrl,
  ).toString();
  const composed = composeBody(
    {
      projectName: project.name,
      payer: settings.payer,
      signature: settings.signature,
      postalAddress: settings.postalAddress,
    },
    { text: draft.body, unsubscribeUrl, linkHosts: linkHostsOf(program) },
  );
  if (!composed.ok) return refuse(composed.refused);
  return {
    creator,
    program,
    goesAt,
    zone: zoneOf(creator.country),
    on: thread
      ? { thread }
      : { open: { projectId: project.id, creatorId: creator.id, connectionId, address, subject } },
    values: {
      id,
      kind: draft.kind,
      author: "agent" as const,
      agentId: agent.id,
      subject,
      body: composed.body,
      scheduledFor: goesAt,
      rfc822MessageId: messageIdFor(id, settings.address),
      unsubscribeUrl,
    },
  };
};

/** **Queues a draft as the rules allow it:** what `prepareDraft` made ready, written; or its refusal. */
export const queueDraft = async (
  outbox: Outbox,
  project: Pick<Project, "id" | "name" | "context">,
  agent: Agent,
  draft: OutreachDraft,
  now = new Date(),
) => {
  const ready = await prepareDraft(outbox, project, agent, draft, now);
  if ("refused" in ready) return ready;
  const queued = await outreach.queue(outbox.db, ready.on, ready.values);
  return { ...queued, goesAt: ready.goesAt, zone: ready.zone };
};

/**
 * **`outreach.classify`'s work:** an agent sorts a reply. `not_interested`
 * suppresses the address (the creator to Declined, by rule); `interested`
 * moves them to Agreed only when the agent says they agreed.
 */
export const classifyReply = async (
  db: Database,
  project: Pick<Project, "id">,
  values: { messageId: string; class: ReplyClass; agreed: boolean },
) => {
  const found = await outreach.incoming(db, project.id, values.messageId);
  if (!found) return { refused: "no such reply in this project" } satisfies Refusal;
  const creator = await creators.get(db, project.id, found.thread.creatorId);
  if (!creator) return { refused: "no such creator in this project" } satisfies Refusal;
  if (values.agreed && values.class !== "interested") {
    return { refused: "only an interested reply says they agreed" } satisfies Refusal;
  }
  if (values.agreed && !canMove(creator.stage, "agreed")) {
    return { refused: moveRefusal(creator.stage, "agreed") ?? "" } satisfies Refusal;
  }
  const message = await outreach.classify(db, found.message.id, values.class);
  const suppresses = replyClasses[values.class].suppresses;
  if (suppresses !== null) {
    await outreach.suppress(db, {
      projectId: project.id,
      address: found.thread.address,
      reason: suppresses,
      messageId: found.message.id,
      connectionId: found.thread.connectionId,
    });
  }
  if (values.agreed) await creators.move(db, creator.id, creator.stage, "agreed");
  const now = await creators.get(db, project.id, creator.id);
  return { message, creator: { id: creator.id, stage: now?.stage ?? creator.stage } };
};

/** A thread with its creator and its messages, in order. */
export const threadPage = async (db: Database, project: Pick<Project, "id">, id: string) => {
  const thread = await outreach.threadOf(db, project.id, id);
  if (!thread) return undefined;
  const [creator, messages] = await Promise.all([
    creators.get(db, project.id, thread.creatorId),
    outreach.messagesOf(db, thread.id),
  ]);
  return {
    thread,
    creator: creator
      ? { id: creator.id, name: creator.name, stage: creator.stage, country: creator.country }
      : null,
    messages,
  };
};

/**
 * **The Outreach page:** today's sends against the day's cap and where the
 * ramp stands, the mailbox's health, the queue, the threads newest first,
 * and the suppressions by reason, as hashes, never addresses.
 */
export const outreachView = async (
  db: Database,
  project: Pick<Project, "id" | "context">,
  now = new Date(),
) => {
  const [program, mailbox] = await Promise.all([programOf(db, project), mailboxOf(db, project.id)]);
  const [today, queue, threads, counts, hashes] = await Promise.all([
    dayOf(db, mailbox?.connection.id ?? null, program, now),
    outreach.queued(db, project.id),
    outreach.threads(db, { projectId: project.id }),
    outreach.suppressionCounts(db, project.id),
    outreach.suppressions(db, project.id),
  ]);
  return {
    mailbox: mailbox && {
      address: mailbox.settings?.address ?? null,
      status: mailbox.connection.status,
      lastCheckedAt: mailbox.connection.lastCheckedAt,
      lastError: mailbox.connection.lastError,
      paused: mailbox.paused,
      pausedAt: mailbox.pausedAt,
      pausedReason: mailbox.pausedReason,
      readAt: mailbox.readAt,
    },
    today: {
      day: capDayOf(now).from,
      sends: today.sends,
      cap: today.cap,
      rampDay: today.rampDay,
      firstSentAt: today.firstSentAt,
      ramp: program.outreachRamp,
      dailyCap: program.outreachDailyCap,
    },
    queue: queue.map(({ message, thread, creator }) => ({
      id: message.id,
      threadId: thread.id,
      creator: { id: creator.id, name: creator.name },
      kind: message.kind,
      subject: message.subject,
      scheduledFor: message.scheduledFor,
      zone: zoneOf(creator.country),
    })),
    threads: threads.map(({ thread, creator, last }) => ({ ...thread, creator, last })),
    suppressions: { counts, hashes },
  };
};

/** The owner's hand on a paused mailbox: it sends again. */
export const unpauseMailbox = async (db: Database, projectId: string) => {
  const mailbox = await mailboxOf(db, projectId);
  if (!mailbox) return { refused: "no mailbox: connect Gmail first" } satisfies Refusal;
  if (!mailbox.paused) return { refused: "the mailbox isn't paused" } satisfies Refusal;
  await outreach.unpause(db, mailbox.connection.id);
  return { unpaused: true as const };
};

/**
 * **What an unsubscribe link names,** by its signed reference: the
 * message, its thread, its project, and whether its address is already
 * suppressed. Undefined for a reference Piggy didn't make. It changes
 * nothing: the page a GET shows reads it.
 */
export const unsubscribeTarget = async (
  services: Pick<Services, "db" | "references">,
  token: string,
) => {
  const { db } = services;
  const read = services.references.read(token);
  const found = read && (await outreach.outgoing(db, read.id));
  if (!found || !read.signedFor(unsubscribeOwner(found.thread.projectId))) return undefined;
  const project = await projects.byId(db, found.thread.projectId);
  if (!project) return undefined;
  return {
    ...found,
    project: { id: project.id, name: project.name },
    suppressed: await outreach.isSuppressed(db, project.id, found.thread.address),
  };
};

/**
 * **An unsubscribe link used** (a POST: the page's button, or a mail
 * program's one-click): the address of the message it names suppressed at
 * once, by rule, in the message's own project. Undefined for a reference
 * Piggy didn't make. Asked again, it suppresses nothing more and answers
 * the same.
 */
export const unsubscribe = async (services: Pick<Services, "db" | "references">, token: string) => {
  const target = await unsubscribeTarget(services, token);
  if (!target) return undefined;
  const suppressed = await outreach.suppress(services.db, {
    projectId: target.project.id,
    address: target.thread.address,
    reason: "unsubscribed",
    messageId: target.message.id,
    connectionId: target.thread.connectionId,
  });
  return { project: target.project, suppressed };
};
