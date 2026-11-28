import type { ConnectionStore } from "@piggy/connections";
import { type OutgoingEmail, sesApi } from "@piggy/connector-ses";
import type { Log } from "@piggy/core";
import { connections, type Database, emails, projects } from "@piggy/db";
import { describeError } from "@piggy/secrets";

/** What the worker asks of a project's mail: the SES connector's client, or one over a test's fake. */
export interface ProjectMailer {
  send: (email: OutgoingEmail) => Promise<{ messageId: string }>;
}

/** A project's mailer, or null while its connection isn't checked `ok`: then the email waits. */
export type MailerFor = (projectId: string, signal: AbortSignal) => Promise<ProjectMailer | null>;

/**
 * Opens a project's mailer from its `ses` connection, through the gentle
 * fetch. A connection not saved, or not checked `ok`, opens nothing.
 */
export const openMailer =
  ({
    db,
    store,
    fetch,
  }: {
    db: Database;
    store: ConnectionStore;
    fetch: typeof globalThis.fetch;
  }): MailerFor =>
  async (projectId, signal) => {
    const connection = await connections.get(db, projectId, "ses");
    if (connection?.status !== "ok") return null;
    const { settings, secret } = await store.openConnection(projectId, "ses");
    return sesApi({ settings, secret, fetch, signal });
  };

/** How long a job's calls to the mailer may take, in all. */
const MAILER_TIMEOUT_MS = 2 * 60_000;

export interface EmailDeps {
  db: Database;
  mailerFor: MailerFor;
  log: Log;
  now?: () => Date;
}

/**
 * **`emails.send`, woken when an email is queued, and every five minutes:**
 * each of a project's queued emails, oldest first, through its mailer
 * (Amazon SES, the project's `ses` connection), from the app's name. Each
 * is moved to `sending` before SES is asked, so two workers never send
 * one; SES's acceptance keeps its `MessageId`. Anything else (a refusal,
 * or a reply lost on the way) fails the email with the words, and nothing
 * sends it again: a retry never sends twice. With SES's connection not
 * checked `ok`, they wait.
 */
export const sendEmails =
  ({ db, mailerFor, log, now = () => new Date() }: EmailDeps) =>
  async ({ projectId }: { projectId?: string }): Promise<void> => {
    const projectIds =
      projectId === undefined ? await emails.projectsWith(db, ["queued"]) : [projectId];
    for (const id of projectIds) {
      const due = await emails.due(db, id);
      if (due.length === 0) continue;
      const project = await projects.byId(db, id);
      const mailer = project && (await mailerFor(id, AbortSignal.timeout(MAILER_TIMEOUT_MS)));
      if (!project || !mailer) {
        log("email waits", { projectId: id, reason: "SES's connection isn't checked ok" });
        continue;
      }
      for (const email of due) {
        if (!(await emails.advance(db, email.id, ["queued"], { status: "sending" }))) continue;
        try {
          const sent = await mailer.send({
            fromName: project.name,
            to: email.to,
            subject: email.subject,
            textBody: email.textBody,
            htmlBody: email.htmlBody,
          });
          await emails.advance(db, email.id, ["sending"], {
            status: "sent",
            messageId: sent.messageId,
            sentAt: now(),
          });
          log("email sent", { projectId: id, emailId: email.id, kind: email.kind });
        } catch (error) {
          await emails.advance(db, email.id, ["sending"], {
            status: "failed",
            error: describeError(error),
          });
          log("email failed", { projectId: id, emailId: email.id, error: describeError(error) });
        }
      }
    }
  };
