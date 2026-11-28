import type { Log } from "@piggy/core";
import {
  methodOf,
  type PaymentRoute,
  type PayoutAccount,
  type PayoutStatus,
  type ProviderRequest,
  type ProviderTransaction,
  payoutKey,
} from "@piggy/creators";
import { type Database, type Payee, type Payout, payouts, type Queue } from "@piggy/db";
import { describeError } from "@piggy/secrets";
import type { Notices } from "./notices.ts";
import { type PayoutsFor, PROVIDER_TIMEOUT_MS, type ProjectPayouts } from "./provider.ts";

const DAY_MS = 86_400_000;

export interface SendDeps {
  db: Database;
  payoutsFor: PayoutsFor;
  /** What the creator is told as each payout settles: their statement, or why it failed. */
  notices: Notices;
  log: Log;
  now?: () => Date;
}

/** How long a sent payout is still read back, for a reversal after it was sent. */
export const REVERSAL_DAYS = 30;

/** The statuses a payout follows its transaction from. */
const following: readonly PayoutStatus[] = ["sending", "awaiting_approval", "pending"];

/** What the payouts' steps are given: the database, the creator's notices, and the provider's name. */
interface Steps {
  db: Database;
  notices: Notices;
  /** The provider's title, for its words on a payout. */
  title: string;
}

/** A payout that failed, with its words: its lines let go, and its creator told. */
const failOne = async (
  { db, notices }: Pick<Steps, "db" | "notices">,
  payout: Payout,
  from: readonly PayoutStatus[],
  reason: string,
) => {
  const failed = await payouts.fail(db, payout.id, from, reason);
  if (failed) await notices.failed(failed, reason);
  return failed;
};

/**
 * Keeps what the provider says of a payout's transaction: pending, sent
 * (and when, its statement then sent to the creator), or failed with the
 * provider's word, its lines let go for the next batch.
 */
const follow = async (deps: Steps, payout: Payout, tx: ProviderTransaction, now: Date) => {
  const outcome = tx.state;
  if (outcome === "failed") {
    return failOne(deps, payout, following, `${deps.title} says the transaction is ${tx.status}`);
  }
  const moved = await payouts.advance(deps.db, payout.id, following, {
    status: outcome,
    transactionId: tx.id,
    error: null,
    ...(outcome === "sent" ? { sentAt: now } : {}),
  });
  if (moved?.status === "sent") await deps.notices.sent(moved);
  return moved;
};

/** A payout's transaction, found among the account's by the key Piggy put in its note. */
const byNote = async (api: PayoutAccount, payout: Payout) => {
  const key = payoutKey(payout.id);
  const since = new Date(payout.createdAt.getTime() - DAY_MS);
  return (await api.transactions(since)).find((t) => t.note === key);
};

/** One way the provider sends: the call, and how a reused key is read back. */
interface Route {
  send: (api: PayoutAccount, payout: Payout, payee: Payee) => Promise<void>;
  readBack: (api: PayoutAccount, payout: Payout) => Promise<void>;
}

/** The owner's own words on the provider's side: the payout's key, so it can be found again. */
const sendOf = (payout: Payout, payee: Payee) => ({
  recipientId: payee.recipientId ?? "",
  amountCents: payout.amountCents,
  idempotencyKey: payoutKey(payout.id),
  note: payoutKey(payout.id),
});

/**
 * **How each route sends, keyed by the provider's `methods[…].route`:**
 * - `direct` (an ACH, say): sent with the payout's key; a reused
 *   key is the first send's, found again by its note;
 * - `approval` (an international wire, say): into the provider's
 *   approval queue, `awaiting_approval` until a second person approves
 *   it; a reused key leaves it awaiting with no request id, and
 *   `payouts.track` finds its transaction by note once approved.
 */
const routes = (deps: Steps, now: () => Date): Record<PaymentRoute, Route> => ({
  direct: {
    send: async (api, payout, payee) => {
      await follow(
        deps,
        payout,
        await api.send(payout.paymentMethod, sendOf(payout, payee)),
        now(),
      );
    },
    readBack: async (api, payout) => {
      const tx = await byNote(api, payout);
      if (!tx)
        throw new Error(`${deps.title} has this payout's key, but its transaction isn't found yet`);
      await follow(deps, payout, tx, now());
    },
  },
  approval: {
    send: async (api, payout, payee) => {
      const request = await api.requestSend(payout.paymentMethod, sendOf(payout, payee));
      await payouts.advance(deps.db, payout.id, ["sending"], {
        status: "awaiting_approval",
        requestId: request.id,
        error: null,
      });
    },
    readBack: async (_, payout) => {
      await payouts.advance(deps.db, payout.id, ["sending"], { status: "awaiting_approval" });
    },
  },
});

/**
 * Sends one payout: `approved` → `sending`, then the provider's call by
 * its route. A lost reply leaves it `sending`, and the retry sends it
 * again with the same key: the provider says the key is used, and the
 * first answer is read back. A final refusal (a 24-hour
 * rule's 400) fails it with the provider's words, never retried.
 */
const sendOne = async (
  deps: Steps,
  { provider, account: api }: ProjectPayouts,
  payout: Payout,
  now: () => Date,
) => {
  const { db } = deps;
  const sending =
    payout.status === "approved"
      ? await payouts.advance(db, payout.id, ["approved"], { status: "sending" })
      : payout;
  if (!sending) return;
  const [payee] = await payouts.payees(db, [payout.creatorId]);
  if (!payee?.recipientId) {
    await failOne(deps, payout, ["sending"], `the creator has no ${deps.title} recipient yet`);
    return;
  }
  const route = routes(deps, now)[methodOf(provider.declaration, payout.paymentMethod).route];
  try {
    await route.send(api, sending, payee);
  } catch (error) {
    const refusal = provider.refusalOf(error);
    if (refusal === "reused") return route.readBack(api, sending);
    if (refusal === "final") {
      await failOne(deps, payout, ["sending"], (error as Error).message);
      return;
    }
    throw error;
  }
};

/**
 * **`payouts.send`, after a batch's approval commits:** each of the
 * project's `approved` payouts, and any left `sending` by a lost reply,
 * sent through the program's provider, one key per payout. While its
 * payouts wait (its connection not checked `ok`, say), they wait `approved`.
 */
export const sendPayouts =
  ({ db, payoutsFor, notices, log, now = () => new Date() }: SendDeps) =>
  async ({ projectId }: { projectId: string }): Promise<void> => {
    const due = await payouts.inStatus(db, projectId, ["approved", "sending"]);
    if (due.length === 0) return;
    const opened = await payoutsFor(projectId, AbortSignal.timeout(PROVIDER_TIMEOUT_MS));
    if ("waits" in opened) return log("payouts wait", { projectId, reason: opened.waits });
    const title = opened.provider.declaration.title;
    let lost: unknown = null;
    for (const payout of due) {
      try {
        await sendOne({ db, notices, title }, opened, payout, now);
        log(`payout sent to ${title}`, { projectId, payoutId: payout.id });
      } catch (error) {
        // Left sending; the job's retry sends it again with the same key.
        log("payout not sent", { projectId, payoutId: payout.id, error: describeError(error) });
        lost = error;
      }
    }
    if (lost !== null) throw lost;
  };

/**
 * What a request in the approval queue makes of a payout: it waits, it
 * follows its transaction once approved, and anything else the provider
 * says (a rejection) fails it with that word.
 */
const onRequest = async (
  deps: Steps,
  api: PayoutAccount,
  payout: Payout,
  request: ProviderRequest,
  now: Date,
) => {
  if (request.outcome === "waits") return;
  if (request.outcome === "refused") {
    await failOne(
      deps,
      payout,
      ["awaiting_approval"],
      `${deps.title}'s request is ${request.status}`,
    );
    return;
  }
  const tx = request.transactionId
    ? await api.transaction(request.transactionId)
    : await byNote(api, payout);
  if (tx) await follow(deps, payout, tx, now);
};

/**
 * Reads one payout back: a pending one by its transaction, a wire by its
 * request, and a wire whose request id was lost by its note.
 */
const readOne = async (deps: Steps, api: PayoutAccount, payout: Payout, now: Date) => {
  if (payout.transactionId)
    return follow(deps, payout, await api.transaction(payout.transactionId), now);
  if (payout.requestId) {
    return onRequest(deps, api, payout, await api.request(payout.requestId), now);
  }
  const tx = await byNote(api, payout);
  if (tx) await follow(deps, payout, tx, now);
};

/** What a payout reversed after it was sent says, on the console and to the creator. */
export const reversedLine = (title: string, status: string) =>
  `${title} says the transaction is ${status}, after it was sent`;

/**
 * **A sent payout read again,** for 30 days: a provider reverses a
 * transfer days after it settled when the bank returns it. A transaction
 * no longer sent fails the payout, its `sent_at` kept, its lines let go
 * for the next batch, and its creator told.
 */
const recheckOne = async (deps: Steps, api: PayoutAccount, payout: Payout) => {
  if (payout.transactionId === null) return;
  const tx = await api.transaction(payout.transactionId);
  if (tx.state !== "failed") return;
  await failOne(deps, payout, ["sent"], reversedLine(deps.title, tx.status));
};

/**
 * **`payouts.track`, every 15 minutes:** each payout not yet final read
 * back from its provider, and each sent in the last 30 days read again for a
 * reversal. A wire awaits its request's approval, then follows its
 * transaction (found by its note when its request id was lost); a pending
 * one becomes sent when the provider says so, or failed with its word, its
 * lines let go. Any payout still `approved` or `sending` is sent again.
 */
export const trackPayouts =
  ({
    db,
    payoutsFor,
    notices,
    log,
    queue,
    now = () => new Date(),
  }: SendDeps & { queue: Pick<Queue, "sendPayouts"> }) =>
  async ({ projectId }: { projectId?: string }): Promise<void> => {
    const open: PayoutStatus[] = ["approved", "sending", "awaiting_approval", "pending"];
    const since = new Date(now().getTime() - REVERSAL_DAYS * DAY_MS);
    const projectIds =
      projectId === undefined
        ? [
            ...new Set([
              ...(await payouts.projectsWith(db, open)),
              ...(await payouts.projectsSentSince(db, since)),
            ]),
          ]
        : [projectId];
    for (const id of projectIds) {
      const opened = await payoutsFor(id, AbortSignal.timeout(PROVIDER_TIMEOUT_MS));
      if ("waits" in opened) {
        log("payouts wait", { projectId: id, reason: opened.waits });
        continue;
      }
      const steps = { db, notices, title: opened.provider.declaration.title };
      for (const payout of await payouts.inStatus(db, id, ["awaiting_approval", "pending"])) {
        try {
          await readOne(steps, opened.account, payout, now());
        } catch (error) {
          log("payout not read", {
            projectId: id,
            payoutId: payout.id,
            error: describeError(error),
          });
        }
      }
      for (const payout of await payouts.sentSince(db, id, since)) {
        try {
          await recheckOne(steps, opened.account, payout);
        } catch (error) {
          log("sent payout not read", {
            projectId: id,
            payoutId: payout.id,
            error: describeError(error),
          });
        }
      }
      if ((await payouts.inStatus(db, id, ["approved", "sending"])).length > 0) {
        await queue.sendPayouts(id);
      }
    }
  };
