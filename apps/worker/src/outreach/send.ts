import { GmailRefused } from "@piggy/connector-gmail";
import type { Log } from "@piggy/core";
import { canMove } from "@piggy/creators";
import { connections, creators, type Database, type Due, outreach } from "@piggy/db";
import {
  nextWindow,
  renderMessage,
  type Standing,
  standingRefusal,
  unsubscribeMailto,
  zoneOf,
} from "@piggy/outreach";
import { describeError } from "@piggy/secrets";
import { MAILBOX_TIMEOUT_MS, type MailboxFor, type ProjectMailbox } from "./mailbox.ts";

export interface SendDeps {
  db: Database;
  log: Log;
  mailboxFor: MailboxFor;
  now?: () => Date;
}

/** What became of one due message this run. */
type Outcome = "sent" | "failed" | "waiting" | "later";

/** The standing rules' facts for a due message, read again now: they may have changed while it waited. */
const standingOf = async (db: Database, { thread, creator }: Due): Promise<Standing> => {
  const connection = await connections.get(db, thread.projectId, "gmail");
  const state = connection && (await outreach.mailboxState(db, connection.id));
  return {
    stage: creator.stage,
    suppressed: await outreach.isSuppressed(db, thread.projectId, thread.address),
    mailbox:
      connection && connection.id === thread.connectionId
        ? { status: connection.status, paused: state?.pausedAt != null }
        : null,
  };
};

/**
 * **`outreach.send`, every minute:** each message that is due goes through
 * its project's mailbox, at most one a mailbox a minute, so the day's sends
 * are spread rather than sent at once when the window opens. Before it
 * goes:
 * - outside the recipient's window now (the worker was down), it moves to the next;
 * - the standing send rules run again: a suppression or a closed stage
 *   fails it, a mailbox that isn't ok or is paused keeps it waiting.
 * A send Gmail refuses, or that fails on the way, is `failed` with the
 * words, and nothing retries it blindly. A pitch sent moves its creator
 * from Candidate to Contacted.
 */
export const sendDue =
  ({ db, log, mailboxFor, now = () => new Date() }: SendDeps) =>
  async (): Promise<void> => {
    const at = now();
    const busy = new Set<string>();
    const opened = new Map<string, Promise<ProjectMailbox>>();
    const counts: Record<Outcome, number> = { sent: 0, failed: 0, waiting: 0, later: 0 };

    const sendOne = async (row: Due): Promise<Outcome> => {
      const { message, thread, creator } = row;
      const program = await creators.program(db, thread.projectId, []);
      const opens = nextWindow(at, zoneOf(creator.country), program.outreachWindow);
      if (opens > at) {
        await outreach.reschedule(db, message.id, opens);
        return "later";
      }
      const refused = standingRefusal(await standingOf(db, row));
      if (refused?.atSend === "fail") {
        await outreach.markFailed(db, message.id, `Not sent: ${refused.sentence}.`);
        return "failed";
      }
      if (refused || thread.connectionId === null) return "waiting";

      if (!opened.has(thread.projectId)) {
        opened.set(
          thread.projectId,
          mailboxFor(thread.projectId, AbortSignal.timeout(MAILBOX_TIMEOUT_MS)),
        );
      }
      try {
        const { mailbox, settings } = await (opened.get(
          thread.projectId,
        ) as Promise<ProjectMailbox>);
        const earlier = await outreach.references(db, thread.id);
        const raw = renderMessage({
          from: { name: settings.displayName, address: settings.address },
          to: thread.address,
          subject: message.subject,
          date: at,
          messageId: message.rfc822MessageId ?? "",
          inReplyTo: earlier.at(-1) ?? null,
          references: earlier,
          unsubscribe: {
            url: message.unsubscribeUrl ?? "",
            mailto: unsubscribeMailto(settings.address),
          },
          body: message.body,
        });
        const sent = await mailbox.send(raw, thread.gmailThreadId);
        await outreach.markSent(db, message.id, {
          gmailMessageId: sent.id,
          gmailThreadId: sent.threadId,
          at,
        });
      } catch (error) {
        const words = error instanceof GmailRefused ? error.message : describeError(error);
        await outreach.markFailed(db, message.id, words);
        log("a message failed", { message: message.id, error: words });
        return "failed";
      }
      if (message.kind === "pitch" && canMove(creator.stage, "contacted")) {
        await creators.move(db, creator.id, creator.stage, "contacted");
      }
      return "sent";
    };

    for (const row of await outreach.due(db, at)) {
      const mailbox = row.thread.connectionId;
      if (mailbox !== null && busy.has(mailbox)) continue;
      const outcome = await sendOne(row);
      counts[outcome] += 1;
      if (outcome === "sent" && mailbox !== null) busy.add(mailbox);
    }
    if (counts.sent + counts.failed + counts.later > 0) log("outbox sent", counts);
  };
