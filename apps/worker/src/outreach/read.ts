import type { GmailMessage } from "@piggy/connector-gmail";
import type { Log } from "@piggy/core";
import { connections, type Database, outreach, type ProjectJob, type Settled } from "@piggy/db";
import { describeError } from "@piggy/secrets";
import { MAILBOX_TIMEOUT_MS, type MailboxFor } from "./mailbox.ts";

export interface ReadDeps {
  db: Database;
  log: Log;
  mailboxFor: MailboxFor;
  now?: () => Date;
}

/** A mailbox's own messages, which history lists too: what it sent, and its drafts. */
const isOwn = (mail: GmailMessage) =>
  mail.labelIds.includes("SENT") || mail.labelIds.includes("DRAFT");

/**
 * **`outreach.read`, every five minutes,** and when a mailbox's connection
 * turns ok: each project's mailbox read since the history id it kept
 * (`history.list`, `messageAdded`). The first time, or once Google no
 * longer has that history id, it reads the last day's messages instead.
 * Each new message is settled (`@piggy/db`'s `outreach.settleIncoming`), and the history id is
 * kept only once all are, so a run that stops is read again.
 */
export const readMailboxes =
  ({ db, log, mailboxFor, now = () => new Date() }: ReadDeps) =>
  async ({ projectId }: ProjectJob): Promise<void> => {
    const mailboxes = (await connections.withStatus(db, "ok")).filter(
      (row) => row.kind === "gmail" && (projectId === undefined || row.projectId === projectId),
    );
    for (const connection of mailboxes) {
      try {
        const { mailbox } = await mailboxFor(
          connection.projectId,
          AbortSignal.timeout(MAILBOX_TIMEOUT_MS),
        );
        const kept = (await outreach.mailboxState(db, connection.id))?.historyId ?? null;
        const since = kept === null ? null : await mailbox.history(kept);
        const read =
          since === null || "expired" in since
            ? {
                historyId: (await mailbox.profile()).historyId,
                messageIds: await mailbox.lastDay(),
              }
            : since;
        const settled: Record<Settled, number> = { ignored: 0, seen: 0, suppressed: 0, answer: 0 };
        for (const id of read.messageIds) {
          if (await outreach.knows(db, connection.id, id)) continue;
          const mail = await mailbox.message(id);
          settled[isOwn(mail) ? "ignored" : await outreach.settleIncoming(db, connection, mail)] +=
            1;
        }
        await outreach.keepHistory(db, connection.id, read.historyId, now());
        if (settled.suppressed + settled.answer > 0) {
          log("mailbox read", { projectId: connection.projectId, ...settled });
        }
      } catch (error) {
        log("mailbox not read", { projectId: connection.projectId, error: describeError(error) });
      }
    }
  };
