import { connectionStore } from "@piggy/connections";
import { offerCodes } from "@piggy/connector-app-store-connect";
import { mailboxOf } from "@piggy/connector-gmail";
import { connectors } from "@piggy/connectors";
import type { AnyImporter } from "@piggy/core";
import { connect, openQueue } from "@piggy/db";
import { type FetchMode, fetches } from "@piggy/fetch";
import { importers as productionImporters } from "@piggy/importers";
import { importService } from "@piggy/imports";
import { getTool, tools } from "@piggy/registry";
import { jsonLog, type Keyring, keyringFromEnv } from "@piggy/secrets";
import { type CreatorApple, makeCodes, sweepCodes } from "./creators/codes.ts";
import { runRules } from "./creators/rules.ts";
import { settleCreators } from "./creators/settle.ts";
import { type MailerFor, openMailer, sendEmails } from "./emails/send.ts";
import { executeRun } from "./execute.ts";
import { fireWatch } from "./fire.ts";
import { executeImport } from "./import.ts";
import type { MailboxFor } from "./outreach/mailbox.ts";
import { readMailboxes } from "./outreach/read.ts";
import { sendDue } from "./outreach/send.ts";
import { payoutNotices } from "./payouts/notices.ts";
import { syncPayees } from "./payouts/payees.ts";
import { proposePayouts } from "./payouts/propose.ts";
import { openPayouts, type PayoutsFor } from "./payouts/provider.ts";
import { sendPayouts, trackPayouts } from "./payouts/send.ts";

export interface WorkerOptions {
  databaseUrl: string;
  fetch: FetchMode;
  /** The owner's zone (`PIGGY_TIMEZONE`): the schedules' clock, payday and a payout's year. */
  zone: string;
  log?: (message: string, data?: Record<string, unknown>) => void;
  /** Wraps the chosen fetch; tests use it to hold a run while they look. */
  wrapFetch?: (fetch: typeof globalThis.fetch) => typeof globalThis.fetch;
  /** Opens the connections importers read: `PIGGY_SECRET_KEY` by default. */
  keyring?: Keyring;
  /** The production list by default; tests bring their own. */
  importers?: readonly AnyImporter[];
  /** Rows per transaction; tests make it small. */
  batchSize?: number;
  /** A project's Apple offer-code client: its App Store Connect connection's, unless a test brings a fake. */
  appleFor?: (projectId: string, signal: AbortSignal) => Promise<CreatorApple>;
  /** A project's payouts: its program's provider over its connection, unless a test brings a fake. */
  payoutsFor?: PayoutsFor;
  /** A project's mailbox: its gmail connection's, unless a test brings a fake. */
  mailboxFor?: MailboxFor;
  /** A project's mailer: its SES connection's, unless a test brings a fake. */
  mailerFor?: MailerFor;
}

/**
 * The worker: runs the run jobs and fires the watches' schedules; runs the
 * import jobs and fires each connection's daily import; makes the
 * program's offer and the creators' codes at Apple, switches off the codes
 * of ended deals daily, settles the creators' attribution and earnings and
 * checks them against Apple's counts after every import and hourly, and runs the
 * rules that make tasks; makes and reads creators' invites to the payout provider,
 * proposes each month's batch on payday, and sends and tracks its payouts;
 * sends the outbox's due messages each minute, and reads each mailbox
 * every five; and sends the app's own email to its creators through
 * Amazon SES.
 */
export const startWorker = async ({
  databaseUrl,
  fetch: mode,
  zone,
  log = jsonLog(),
  wrapFetch = (f) => f,
  keyring = keyringFromEnv(),
  importers = productionImporters,
  batchSize,
  appleFor,
  payoutsFor,
  mailboxFor,
  mailerFor,
}: WorkerOptions) => {
  const connection = connect(databaseUrl);
  const { db } = connection;
  const queue = await openQueue(databaseUrl, "worker", zone);
  const fetch = wrapFetch(await fetches[mode]([...tools, ...importers, ...connectors]));
  const store = connectionStore({ db, keyring });
  const service = importService({ db, queue, importers, zone });
  const getImporter = (source: string) => importers.find((i) => i.source === source);

  await queue.workRuns(executeRun({ db, fetch, getTool, log }));
  await queue.workFirings(fireWatch({ db, queue, getTool, log }));
  await queue.workImports(executeImport({ db, store, fetch, getImporter, log, batchSize, queue }));
  await queue.workImportFirings(async ({ projectId, source }) => {
    const started = await service.start(projectId, source, "schedule");
    if (started.ok) return log("import fired", { projectId, source, importId: started.import.id });
    // Its connection changed since the schedule was made: bring the schedule in step.
    await service.sync(projectId, source);
    log("import not fired", { projectId, source, reason: started.reason });
  });
  const apple =
    appleFor ??
    (async (projectId: string, signal: AbortSignal) => {
      const { settings, secret } = await store.openConnection(projectId, "app-store-connect");
      return offerCodes({ settings, secret, fetch, signal });
    });
  await queue.workCodes(makeCodes({ db, appleFor: apple, log }));
  await queue.workCodeSweeps(sweepCodes({ db, appleFor: apple, log }));
  await queue.workSettles(settleCreators({ db, log }));
  await queue.workRules(runRules({ db, log }));
  const payouts = payoutsFor ?? openPayouts({ db, store, fetch });
  await queue.workPayeesSync(syncPayees({ db, payoutsFor: payouts, log }));
  await queue.workProposals(proposePayouts({ db, payoutsFor: payouts, log, zone }));
  const notices = payoutNotices({ db, wake: (projectId) => queue.wake("emailsSend", projectId) });
  await queue.workPayouts(sendPayouts({ db, payoutsFor: payouts, notices, log }));
  await queue.workTracking(trackPayouts({ db, payoutsFor: payouts, notices, log, queue }));
  const mailbox: MailboxFor =
    mailboxFor ??
    (async (projectId, signal) => {
      const { settings, secret } = await store.openConnection(projectId, "gmail");
      return { mailbox: mailboxOf({ secret, fetch, signal }), settings };
    });
  await queue.workOutreachSends(sendDue({ db, log, mailboxFor: mailbox }));
  await queue.workOutreachReads(readMailboxes({ db, log, mailboxFor: mailbox }));
  const mailer = mailerFor ?? openMailer({ db, store, fetch });
  await queue.workEmails(sendEmails({ db, mailerFor: mailer, log }));
  await queue.scheduleCreators();
  const scheduled = await service.syncAll();
  log("worker started", { fetch: mode, importsScheduled: scheduled, pid: process.pid });
  return {
    queue,
    stop: async () => {
      await queue.stop();
      await connection.close();
    },
  };
};
