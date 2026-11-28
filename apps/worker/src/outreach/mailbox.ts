import type { GmailSettings, Mailbox } from "@piggy/connector-gmail";

/** A project's mailbox as the outbox works it: the Gmail calls, and the connection's settings. */
export interface ProjectMailbox {
  mailbox: Mailbox;
  settings: GmailSettings;
}

/** Opens a project's mailbox: its gmail connection's, unless a test brings a fake. */
export type MailboxFor = (projectId: string, signal: AbortSignal) => Promise<ProjectMailbox>;

/** How long one mailbox's sends or reads may take in a run. */
export const MAILBOX_TIMEOUT_MS = 60_000;
