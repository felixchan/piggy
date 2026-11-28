import { createHash } from "node:crypto";
import { type CreatorStage, canMove } from "@piggy/creators";
import { taskRules } from "@piggy/door";
import {
  addressKey,
  type Incoming,
  type MessageAuthor,
  type MessageKind,
  ownLines,
  type ReplyClass,
  type SuppressionReason,
  settleReply,
  suppressionReasons,
} from "@piggy/outreach";
import { and, asc, count, desc, eq, inArray, isNotNull, lte, ne, type SQL, sql } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import { get as getCreator, move as moveCreator } from "./creators.ts";
import { creator, mailbox, message, suppression, thread } from "./schema/index.ts";
import { createOnce as createTaskOnce } from "./tasks.ts";

export type Thread = typeof thread.$inferSelect;
export type Message = typeof message.$inferSelect;
export type Suppression = typeof suppression.$inferSelect;
export type MailboxState = typeof mailbox.$inferSelect;

type Db = Database | Transaction;

/** The sha256 a suppression keeps of an address: lower-cased and trimmed first, as hex. */
export const hashAddress = (address: string): string =>
  createHash("sha256").update(addressKey(address)).digest("hex");

/** The same hash of a thread's address, in SQL, so a suppression finds its threads. */
const addressHashOf = (column: SQL | typeof thread.address) =>
  sql<string>`encode(sha256(convert_to(lower(btrim(${column})), 'UTF8')), 'hex')`;

// ── Suppressions ─────────────────────────────────────────────────────────

/** Whether a project's suppression list holds the address. */
export const isSuppressed = async (db: Db, projectId: string, address: string): Promise<boolean> =>
  (
    await db
      .select({ id: suppression.id })
      .from(suppression)
      .where(
        and(
          eq(suppression.projectId, projectId),
          eq(suppression.addressHash, hashAddress(address)),
        ),
      )
      .limit(1)
  ).length > 0;

export interface Suppressed {
  /** The new row, or undefined when the address was already suppressed. */
  suppression: Suppression | undefined;
  /** The threads to the address that this closed. */
  closed: number;
  /** Messages that were waiting to go to it, and now won't. */
  stopped: number;
  /** The creators moved, by the reason's stage. */
  moved: { id: string; from: CreatorStage; to: CreatorStage }[];
  /** Whether it paused the mailbox (a complaint). */
  paused: boolean;
}

/**
 * **Suppresses an address in a project, by rule, at once and for good,**
 * in one transaction:
 * - its row (the first reason stays);
 * - every thread to it closed, and every message waiting to go to it failed with why;
 * - each of their creators moved to the reason's stage, where the stage table allows it
 *   (a bounce leaves the stage);
 * - for a complaint, the mailbox it came through paused (rule 5).
 */
export const suppress = (
  db: Database,
  values: {
    projectId: string;
    address: string;
    reason: SuppressionReason;
    messageId: string | null;
    /** The mailbox the message went through, which a complaint pauses. */
    connectionId: string | null;
  },
): Promise<Suppressed> =>
  db.transaction(async (tx) => {
    const addressHash = hashAddress(values.address);
    const rule = suppressionReasons[values.reason];
    const [made] = await tx
      .insert(suppression)
      .values({
        projectId: values.projectId,
        addressHash,
        reason: values.reason,
        messageId: values.messageId,
      })
      .onConflictDoNothing()
      .returning();
    const toIt = and(
      eq(thread.projectId, values.projectId),
      sql`${addressHashOf(thread.address)} = ${addressHash}`,
    );
    const toThreads = await tx
      .select({ id: thread.id, creatorId: thread.creatorId })
      .from(thread)
      .where(toIt);
    const closed = await tx
      .update(thread)
      .set({ status: "closed" })
      .where(and(toIt, ne(thread.status, "closed")))
      .returning({ id: thread.id });
    const stopped =
      toThreads.length === 0
        ? []
        : await tx
            .update(message)
            .set({
              status: "failed",
              error: `Not sent: the address was suppressed (${values.reason}).`,
            })
            .where(
              and(
                eq(message.status, "queued"),
                inArray(
                  message.threadId,
                  toThreads.map((row) => row.id),
                ),
              ),
            )
            .returning({ id: message.id });
    const moved: Suppressed["moved"] = [];
    if (rule.stage !== null) {
      for (const creatorId of new Set(toThreads.map((row) => row.creatorId))) {
        const [found] = await tx
          .select({ stage: creator.stage })
          .from(creator)
          .where(eq(creator.id, creatorId));
        if (found && canMove(found.stage, rule.stage)) {
          await moveCreator(tx, creatorId, found.stage, rule.stage);
          moved.push({ id: creatorId, from: found.stage, to: rule.stage });
        }
      }
    }
    if (rule.pauses && values.connectionId !== null) {
      await pause(
        tx,
        values.connectionId,
        `A complaint about a message to an address now suppressed (${addressHash.slice(0, 12)}).`,
      );
    }
    return {
      suppression: made,
      closed: closed.length,
      stopped: stopped.length,
      moved,
      paused: rule.pauses && values.connectionId !== null,
    };
  });

/** A project's suppressions by reason. */
export const suppressionCounts = async (
  db: Database,
  projectId: string,
): Promise<{ reason: SuppressionReason; count: number }[]> =>
  db
    .select({ reason: suppression.reason, count: count() })
    .from(suppression)
    .where(eq(suppression.projectId, projectId))
    .groupBy(suppression.reason)
    .orderBy(asc(suppression.reason));

/** A project's suppressions, newest first: hashes only, never an address. */
export const suppressions = (db: Database, projectId: string, limit = 200) =>
  db
    .select({
      addressHash: suppression.addressHash,
      reason: suppression.reason,
      at: suppression.at,
    })
    .from(suppression)
    .where(eq(suppression.projectId, projectId))
    .orderBy(desc(suppression.at))
    .limit(limit);

// ── Threads and what is queued ───────────────────────────────────────────

/** A creator's latest thread, if one was ever begun. */
export const latestThread = async (db: Db, creatorId: string): Promise<Thread | undefined> =>
  (
    await db
      .select()
      .from(thread)
      .where(eq(thread.creatorId, creatorId))
      .orderBy(desc(thread.createdAt))
      .limit(1)
  )[0];

export const threadOf = async (
  db: Db,
  projectId: string,
  id: string,
): Promise<Thread | undefined> =>
  (
    await db
      .select()
      .from(thread)
      .where(and(eq(thread.projectId, projectId), eq(thread.id, id)))
      .limit(1)
  )[0];

/** What the send rules read of a thread: whether they wrote, Piggy's follow-ups, and its last message. */
export const threadFacts = async (db: Db, threadId: string) => {
  const [row] = await db
    .select({
      replied: sql<boolean>`bool_or(${message.direction} = 'in')`,
      followUps: sql<number>`count(*) filter (where ${message.kind} = 'follow_up' and ${message.status} <> 'failed')::int`,
      lastOutAt: sql<Date | null>`max(coalesce(${message.sentAt}, ${message.scheduledFor})) filter (where ${message.direction} = 'out' and ${message.status} <> 'failed')`,
    })
    .from(message)
    .where(eq(message.threadId, threadId));
  return {
    replied: row?.replied ?? false,
    followUps: row?.followUps ?? 0,
    lastOutAt: row?.lastOutAt ? new Date(row.lastOutAt) : null,
  };
};

export interface QueueValues {
  /** Made by the caller, so the unsubscribe link can sign it before the row exists. */
  id: string;
  kind: MessageKind;
  author: MessageAuthor;
  agentId: string | null;
  subject: string;
  body: string;
  scheduledFor: Date;
  rfc822MessageId: string;
  unsubscribeUrl: string;
}

/**
 * Queues an outgoing message: on its thread, or on a new one a pitch
 * opens (its subject the pitch's). One transaction.
 */
export const queue = (
  db: Db,
  on:
    | { thread: Thread }
    | {
        open: Pick<Thread, "projectId" | "creatorId" | "connectionId" | "address" | "subject">;
      },
  values: QueueValues,
): Promise<{ thread: Thread; message: Message }> =>
  db.transaction(async (tx) => {
    const into =
      "thread" in on ? on.thread : one(await tx.insert(thread).values(on.open).returning());
    const queued = one(
      await tx
        .insert(message)
        .values({ ...values, threadId: into.id, direction: "out", status: "queued" })
        .returning(),
    );
    return { thread: into, message: queued };
  });

/** Piggy's messages from a mailbox (queued or sent, never failed) that go between two moments. */
export const sendsBetween = async (
  db: Db,
  connectionId: string,
  from: Date,
  until: Date,
): Promise<number> =>
  one(
    await db
      .select({ count: count() })
      .from(message)
      .innerJoin(thread, eq(thread.id, message.threadId))
      .where(
        and(
          eq(thread.connectionId, connectionId),
          eq(message.direction, "out"),
          ne(message.status, "failed"),
          sql`${message.scheduledFor} >= ${from} and ${message.scheduledFor} < ${until}`,
        ),
      ),
  ).count;

/** When a mailbox first sent anything, or null before it has. */
export const firstSentAt = async (db: Db, connectionId: string): Promise<Date | null> => {
  const [row] = await db
    .select({ at: sql<Date | null>`min(${message.sentAt})` })
    .from(message)
    .innerJoin(thread, eq(thread.id, message.threadId))
    .where(and(eq(thread.connectionId, connectionId), eq(message.status, "sent")));
  return row?.at ? new Date(row.at) : null;
};

/** A message with its thread and its creator: what the worker sends, and the console lists. */
const withThread = {
  message,
  thread,
  creator: { id: creator.id, name: creator.name, stage: creator.stage, country: creator.country },
};

/** A project's queue: what will go, soonest first. */
export const queued = (db: Database, projectId: string) =>
  db
    .select(withThread)
    .from(message)
    .innerJoin(thread, eq(thread.id, message.threadId))
    .innerJoin(creator, eq(creator.id, thread.creatorId))
    .where(and(eq(thread.projectId, projectId), eq(message.status, "queued")))
    .orderBy(asc(message.scheduledFor), asc(message.createdAt));

export type Due = Awaited<ReturnType<typeof due>>[number];

/** Every message due to go, soonest first, with its thread and creator. */
export const due = (db: Database, now: Date) =>
  db
    .select(withThread)
    .from(message)
    .innerJoin(thread, eq(thread.id, message.threadId))
    .innerJoin(creator, eq(creator.id, thread.creatorId))
    .where(and(eq(message.status, "queued"), lte(message.scheduledFor, now)))
    .orderBy(asc(message.scheduledFor), asc(message.createdAt));

/** A sent message: Gmail's ids kept, the thread's Gmail thread with it. */
export const markSent = (
  db: Database,
  id: string,
  sent: { gmailMessageId: string; gmailThreadId: string; at: Date },
): Promise<Message> =>
  db.transaction(async (tx) => {
    const done = one(
      await tx
        .update(message)
        .set({ status: "sent", sentAt: sent.at, gmailMessageId: sent.gmailMessageId, error: null })
        .where(and(eq(message.id, id), eq(message.status, "queued")))
        .returning(),
    );
    await tx
      .update(thread)
      .set({ gmailThreadId: sent.gmailThreadId })
      .where(and(eq(thread.id, done.threadId), sql`${thread.gmailThreadId} is null`));
    return done;
  });

/** A message that won't go: with Google's words, or the rule's. */
export const markFailed = async (db: Database, id: string, error: string): Promise<void> => {
  await db
    .update(message)
    .set({ status: "failed", error })
    .where(and(eq(message.id, id), eq(message.status, "queued")));
};

/** A queued message moved to the recipient's next window. */
export const reschedule = async (db: Database, id: string, at: Date): Promise<void> => {
  await db
    .update(message)
    .set({ scheduledFor: at })
    .where(and(eq(message.id, id), eq(message.status, "queued")));
};

/** A thread's Message-IDs in order, sent and received: a later message's References. */
export const references = async (db: Db, threadId: string): Promise<string[]> =>
  (
    await db
      .select({ id: message.rfc822MessageId })
      .from(message)
      .where(
        and(
          eq(message.threadId, threadId),
          isNotNull(message.rfc822MessageId),
          inArray(message.status, ["sent", "received"]),
        ),
      )
      .orderBy(asc(message.createdAt))
  ).map((row) => row.id as string);

// ── What comes back ──────────────────────────────────────────────────────

/** The thread a mailbox's Gmail thread is. */
export const threadByGmail = async (
  db: Db,
  connectionId: string,
  gmailThreadId: string,
): Promise<Thread | undefined> =>
  (
    await db
      .select()
      .from(thread)
      .where(and(eq(thread.connectionId, connectionId), eq(thread.gmailThreadId, gmailThreadId)))
      .limit(1)
  )[0];

/** Piggy's own message among some Message-IDs, in a project: what a bounce or a report is about. */
export const sentByMessageIds = async (
  db: Db,
  projectId: string,
  ids: readonly string[],
): Promise<{ message: Message; thread: Thread } | undefined> =>
  ids.length === 0
    ? undefined
    : (
        await db
          .select({ message, thread })
          .from(message)
          .innerJoin(thread, eq(thread.id, message.threadId))
          .where(
            and(
              eq(thread.projectId, projectId),
              eq(message.direction, "out"),
              inArray(message.rfc822MessageId, [...ids]),
            ),
          )
          .limit(1)
      )[0];

/** Whether a mailbox's message is already one of Piggy's, sent or received. */
export const knows = async (db: Db, connectionId: string, gmailMessageId: string) =>
  (
    await db
      .select({ id: message.id })
      .from(message)
      .innerJoin(thread, eq(thread.id, message.threadId))
      .where(and(eq(thread.connectionId, connectionId), eq(message.gmailMessageId, gmailMessageId)))
      .limit(1)
  ).length > 0;

/**
 * A message that came back on a thread, received once: undefined when it
 * was received before. A reply marks an open thread replied.
 */
export const receive = (
  db: Database,
  values: {
    threadId: string;
    gmailMessageId: string;
    rfc822MessageId: string | null;
    subject: string;
    body: string;
    receivedAt: Date;
  },
): Promise<Message | undefined> =>
  db.transaction(async (tx) => {
    const { receivedAt, ...rest } = values;
    const [received] = await tx
      .insert(message)
      .values({
        ...rest,
        sentAt: receivedAt,
        direction: "in",
        author: "creator",
        status: "received",
      })
      .onConflictDoNothing()
      .returning();
    if (received) {
      await tx
        .update(thread)
        .set({ status: "replied" })
        .where(and(eq(thread.id, values.threadId), eq(thread.status, "open")));
    }
    return received;
  });

/** A message that came, as the reading gives it: what the reply rules read, and its ids. */
export interface IncomingMail extends Incoming {
  /** Gmail's id and thread. */
  id: string;
  threadId: string;
  /** Its own Message-ID, and the ones it refers to. */
  messageId: string | null;
  references: string[];
  receivedAt: Date;
}

/** What one message read came to. */
export type Settled = "ignored" | "seen" | "suppressed" | "answer";

/**
 * **One message that came, settled:** stored on its thread (found by its
 * Gmail thread, or by the Message-ID of Piggy's own it refers to, as a
 * bounce or an abuse report does), then the reply rules, in order. A rule
 * that matches suppresses the address by rule; any other reply moves its
 * creator to Replied and becomes an `answer` task for the agents. A
 * message on no thread of Piggy's is left alone, never stored.
 */
export const settleIncoming = async (
  db: Database,
  connection: { id: string; projectId: string },
  mail: IncomingMail,
): Promise<Settled> => {
  const thread =
    (await threadByGmail(db, connection.id, mail.threadId)) ??
    (await sentByMessageIds(db, connection.projectId, mail.references))?.thread;
  if (!thread) return "ignored";
  const received = await receive(db, {
    threadId: thread.id,
    gmailMessageId: mail.id,
    rfc822MessageId: mail.messageId,
    subject: mail.subject,
    body: mail.text,
    receivedAt: mail.receivedAt,
  });
  if (!received) return "seen";

  const reason = settleReply(mail);
  if (reason !== null) {
    await suppress(db, {
      projectId: thread.projectId,
      address: thread.address,
      reason,
      messageId: received.id,
      connectionId: connection.id,
    });
    return "suppressed";
  }
  const creator = await getCreator(db, thread.projectId, thread.creatorId);
  if (creator && canMove(creator.stage, "replied")) {
    await moveCreator(db, creator.id, creator.stage, "replied");
  }
  const rule = taskRules.answer;
  await createTaskOnce(db, {
    projectId: thread.projectId,
    kind: rule.kind,
    title: `Answer ${creator?.name ?? "a creator"}`,
    body: `${mail.subject}\n${ownLines(mail.text).join("\n")}\nRead the thread (outreach.thread), sort the reply (outreach.classify), and answer with outreach.send (kind reply) if it needs one.`,
    payload: { thread: thread.id, message: received.id },
    assignee: null,
    dueAt: null,
    createdBy: "answer",
    ruleKey: `answer:${received.id}`,
  });
  return "answer";
};

/** An incoming message of a project, with its thread. */
export const incoming = async (db: Db, projectId: string, id: string) =>
  (
    await db
      .select({ message, thread })
      .from(message)
      .innerJoin(thread, eq(thread.id, message.threadId))
      .where(and(eq(thread.projectId, projectId), eq(message.id, id), eq(message.direction, "in")))
      .limit(1)
  )[0];

/** One of Piggy's own messages, whatever its project, with its thread: what an unsubscribe link names. */
export const outgoing = async (db: Db, id: string) =>
  (
    await db
      .select({ message, thread })
      .from(message)
      .innerJoin(thread, eq(thread.id, message.threadId))
      .where(and(eq(message.id, id), eq(message.direction, "out")))
      .limit(1)
  )[0];

/** How an agent sorted an incoming message. */
export const classify = async (db: Db, id: string, value: ReplyClass): Promise<Message> =>
  one(await db.update(message).set({ class: value }).where(eq(message.id, id)).returning());

// ── The console's lists ──────────────────────────────────────────────────

/** The latest message of each thread. */
const lastOf = (db: Database, threadIds: readonly string[]) =>
  threadIds.length === 0
    ? Promise.resolve([])
    : db
        .selectDistinctOn([message.threadId], {
          threadId: message.threadId,
          direction: message.direction,
          kind: message.kind,
          status: message.status,
          at: sql<Date>`coalesce(${message.sentAt}, ${message.scheduledFor}, ${message.createdAt})`,
        })
        .from(message)
        .where(inArray(message.threadId, [...threadIds]))
        .orderBy(message.threadId, desc(message.createdAt));

/** Threads, newest first, each with its creator and its last message: a project's, or some creators'. */
export const threads = async (
  db: Database,
  where: { projectId: string } | { creatorIds: readonly string[] },
  limit = 200,
) => {
  if ("creatorIds" in where && where.creatorIds.length === 0) return [];
  const rows = await db
    .select({ thread, creator: { id: creator.id, name: creator.name } })
    .from(thread)
    .innerJoin(creator, eq(creator.id, thread.creatorId))
    .where(
      "projectId" in where
        ? eq(thread.projectId, where.projectId)
        : inArray(thread.creatorId, [...where.creatorIds]),
    )
    .orderBy(desc(thread.createdAt), desc(thread.id))
    .limit(limit);
  const last = new Map(
    (
      await lastOf(
        db,
        rows.map((row) => row.thread.id),
      )
    ).map((row) => [row.threadId, row]),
  );
  return rows.map((row) => ({ ...row, last: last.get(row.thread.id) ?? null }));
};

/** A thread's messages, in order. */
export const messagesOf = (db: Db, threadId: string): Promise<Message[]> =>
  db
    .select()
    .from(message)
    .where(eq(message.threadId, threadId))
    .orderBy(asc(message.createdAt), asc(message.id));

/** A project's threads that wait on a follow-up: open (no reply), nothing queued, Piggy's last message sent. */
export const waitingForReply = (db: Database, projectIds: readonly string[]) =>
  projectIds.length === 0
    ? Promise.resolve([])
    : db
        .select({
          thread,
          creatorName: creator.name,
          followUps: sql<number>`count(*) filter (where ${message.kind} = 'follow_up' and ${message.status} = 'sent')::int`,
          lastSentAt: sql<Date>`max(${message.sentAt}) filter (where ${message.direction} = 'out' and ${message.status} = 'sent')`,
        })
        .from(thread)
        .innerJoin(creator, eq(creator.id, thread.creatorId))
        .innerJoin(message, eq(message.threadId, thread.id))
        .where(and(inArray(thread.projectId, [...projectIds]), eq(thread.status, "open")))
        .groupBy(thread.id, creator.name)
        .having(
          sql`count(*) filter (where ${message.status} = 'queued') = 0 and max(${message.sentAt}) filter (where ${message.direction} = 'out' and ${message.status} = 'sent') is not null`,
        );

// ── The mailbox's own state ──────────────────────────────────────────────

export const mailboxState = async (
  db: Db,
  connectionId: string,
): Promise<MailboxState | undefined> =>
  (await db.select().from(mailbox).where(eq(mailbox.connectionId, connectionId)).limit(1))[0];

/** Where the mailbox's reading reached. */
export const keepHistory = async (
  db: Database,
  connectionId: string,
  historyId: string,
  at: Date,
): Promise<void> => {
  await db
    .insert(mailbox)
    .values({ connectionId, historyId, readAt: at })
    .onConflictDoUpdate({ target: mailbox.connectionId, set: { historyId, readAt: at } });
};

/** Pauses a mailbox, with why; one paused already keeps its first reason. */
export const pause = async (db: Db, connectionId: string, reason: string): Promise<void> => {
  await db
    .insert(mailbox)
    .values({ connectionId, pausedAt: sql`now()`, pausedReason: reason })
    .onConflictDoUpdate({
      target: mailbox.connectionId,
      set: { pausedAt: sql`now()`, pausedReason: reason },
      setWhere: sql`${mailbox.pausedAt} is null`,
    });
};

/** The owner's hand: the mailbox sends again. */
export const unpause = async (db: Database, connectionId: string): Promise<void> => {
  await db
    .update(mailbox)
    .set({ pausedAt: null, pausedReason: null })
    .where(eq(mailbox.connectionId, connectionId));
};
