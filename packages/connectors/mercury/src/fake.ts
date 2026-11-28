import type { TransactionStatus } from "./client.ts";
import { environments } from "./connector.ts";

/*
 * **A fake Mercury, for tests:** an in-memory account behind a `fetch`, so
 * the real client is what talks to it. Its rules are shaped from Mercury's
 * documentation as read, not yet recorded:
 * - a reused idempotency key answers 409;
 * - the same recipient, account and amount within 24 hours answers 400,
 *   whatever the key;
 * - an international wire goes only through `request-send-money`, into the
 *   approval queue (`pendingApproval`), and becomes a transaction when it
 *   is `approved`;
 * - an invite is `created`, then the creator completes it.
 * A test drives what only Mercury's people would: an invite completed, a
 * request approved, a transaction settled; and it can lose a reply after
 * the work is done, as a dropped connection would.
 */

const DAY_MS = 86_400_000;

interface FakeTransaction {
  id: string;
  status: TransactionStatus;
  amount: number;
  recipientId: string | null;
  counterpartyName: string | null;
  note: string | null;
  createdAt: Date;
  postedAt: Date | null;
}

interface FakeRequest {
  requestId: string;
  status: string;
  recipientId: string;
  amount: number;
  note: string | null;
  transactionId: string | null;
}

interface FakeInvite {
  id: string;
  contactEmail: string;
  name: string;
  status: "created" | "completed" | "expired" | "declined";
  recipientId: string | null;
  /** Whether Piggy asked Mercury to email the invite: a test reads it, Mercury's reply doesn't carry it. */
  sendEmail: boolean;
}

/** The calls that move money or make something, by kind. */
export type FakeCall = "send" | "request" | "invite";

export interface FakeMercuryOptions {
  accountId?: string;
  environment?: keyof typeof environments;
  now?: () => Date;
}

export const fakeMercury = ({
  accountId = "acct-fake",
  environment = "sandbox",
  now = () => new Date(),
}: FakeMercuryOptions = {}) => {
  const base = environments[environment].url;
  const transactions = new Map<string, FakeTransaction>();
  const requests = new Map<string, FakeRequest>();
  const invites = new Map<string, FakeInvite>();
  const recipients = new Map<string, { id: string; name: string; emails: string[] }>();
  const keys = new Map<string, string>();
  /** Every call that made something, accepted or not. */
  const made: Record<FakeCall, number> = { send: 0, request: 0, invite: 0 };
  const lose = new Set<FakeCall>();
  let n = 0;
  const next = (prefix: string) => {
    n += 1;
    return `${prefix}-${String(n).padStart(4, "0")}`;
  };

  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const refuse = (status: number, message: string) => json({ errors: { message } }, status);
  const txOut = (t: FakeTransaction) => ({
    id: t.id,
    status: t.status,
    amount: t.amount,
    createdAt: t.createdAt.toISOString(),
    postedAt: t.postedAt?.toISOString() ?? null,
    estimatedDeliveryDate: null,
    counterpartyName: t.counterpartyName,
    note: t.note,
  });
  const inviteOut = (i: FakeInvite) => ({
    id: i.id,
    onboardingUrl: `https://app-sandbox.mercury.com/recipient-onboarding/${i.id}`,
    status: i.status,
    expiresAt: new Date(now().getTime() + 30 * DAY_MS).toISOString(),
    recipientId: i.recipientId,
    contactEmail: i.contactEmail,
  });

  /** After the work is done, the reply is lost: the caller sees a dropped connection. */
  const reply = (call: FakeCall, response: Response) => {
    if (lose.delete(call)) throw new TypeError("fetch failed: the connection dropped");
    return response;
  };

  /** Mercury's 24-hour rule: the same recipient and amount from this account, whatever the key. */
  const duplicate = (recipientId: string, amount: number) =>
    [...transactions.values()].some(
      (t) =>
        t.recipientId === recipientId &&
        t.amount === -amount &&
        now().getTime() - t.createdAt.getTime() < DAY_MS,
    );

  const routes: [
    string,
    RegExp,
    (match: RegExpMatchArray, body: Record<string, unknown>, url: URL) => Response,
  ][] = [
    ["GET", /^\/accounts$/, () => json({ accounts: [{ id: accountId, name: "Checking" }] })],
    [
      "POST",
      /^\/account\/([^/]+)\/transactions$/,
      (_, body) => {
        made.send += 1;
        const key = String(body.idempotencyKey);
        if (keys.has(key)) return refuse(409, "This idempotency key was already used.");
        const recipientId = String(body.recipientId);
        const amount = Number(body.amount);
        if (duplicate(recipientId, amount)) {
          return refuse(
            400,
            "A transaction to this recipient for this amount was made in the last 24 hours.",
          );
        }
        const t: FakeTransaction = {
          id: next("txn"),
          status: "pending",
          amount: -amount,
          recipientId,
          counterpartyName: recipients.get(recipientId)?.name ?? null,
          note: typeof body.note === "string" ? body.note : null,
          createdAt: now(),
          postedAt: null,
        };
        transactions.set(t.id, t);
        keys.set(key, t.id);
        return reply("send", json(txOut(t)));
      },
    ],
    [
      "GET",
      /^\/account\/([^/]+)\/transactions$/,
      (_, __, url) => {
        const start = url.searchParams.get("start");
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const limit = Number(url.searchParams.get("limit") ?? 500);
        const all = [...transactions.values()].filter(
          (t) => start === null || t.createdAt.toISOString().slice(0, 10) >= start,
        );
        return json({
          total: all.length,
          transactions: all.slice(offset, offset + limit).map(txOut),
        });
      },
    ],
    [
      "GET",
      /^\/account\/([^/]+)\/transaction\/([^/]+)$/,
      (match) => {
        const t = transactions.get(decodeURIComponent(match[2] ?? ""));
        return t ? json(txOut(t)) : refuse(404, "Transaction not found.");
      },
    ],
    [
      "POST",
      /^\/account\/([^/]+)\/request-send-money$/,
      (_, body) => {
        made.request += 1;
        const key = String(body.idempotencyKey);
        if (keys.has(key)) return refuse(409, "This idempotency key was already used.");
        const r: FakeRequest = {
          requestId: next("req"),
          status: "pendingApproval",
          recipientId: String(body.recipientId),
          amount: Number(body.amount),
          note: typeof body.note === "string" ? body.note : null,
          transactionId: null,
        };
        requests.set(r.requestId, r);
        keys.set(key, r.requestId);
        return reply("request", json(r));
      },
    ],
    [
      "GET",
      /^\/request-send-money\/([^/]+)$/,
      (match) => {
        const r = requests.get(decodeURIComponent(match[1] ?? ""));
        return r ? json(r) : refuse(404, "Request not found.");
      },
    ],
    ["GET", /^\/recipients$/, () => json({ recipients: [...recipients.values()] })],
    [
      "GET",
      /^\/recipient\/([^/]+)$/,
      (match) => {
        const r = recipients.get(decodeURIComponent(match[1] ?? ""));
        return r ? json(r) : refuse(404, "Recipient not found.");
      },
    ],
    [
      "POST",
      /^\/recipients\/invites$/,
      (_, body) => {
        made.invite += 1;
        const invite: FakeInvite = {
          id: next("inv"),
          contactEmail: String(body.contactEmail),
          name: String(body.name),
          status: "created",
          recipientId: null,
          sendEmail: body.sendEmail === true,
        };
        invites.set(invite.id, invite);
        return reply("invite", json(inviteOut(invite), 201));
      },
    ],
    [
      "GET",
      /^\/recipients\/invites\/([^/]+)$/,
      (match) => {
        const invite = invites.get(decodeURIComponent(match[1] ?? ""));
        return invite ? json(inviteOut(invite)) : refuse(404, "Invite not found.");
      },
    ],
  ];

  /** Every request that reached it: its method and path. */
  const asked: { method: string; path: string }[] = [];

  const fetch = (async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (!url.href.startsWith(base)) throw new Error(`the fake Mercury doesn't answer ${url.host}`);
    if (!request.headers.get("authorization")?.startsWith("Bearer secret-token:")) {
      return refuse(401, "Invalid token.");
    }
    const path = url.pathname.slice(new URL(base).pathname.length);
    asked.push({ method: request.method, path });
    const body =
      request.method === "GET" ? {} : ((await request.json()) as Record<string, unknown>);
    for (const [method, pattern, answer] of routes) {
      const match = path.match(pattern);
      if (method === request.method && match) return answer(match, body, url);
    }
    return refuse(404, `No route ${request.method} ${path}.`);
  }) as typeof globalThis.fetch;

  const transactionOf = (id: string) => {
    const t = transactions.get(id);
    if (!t) throw new Error(`no transaction ${id}`);
    return t;
  };

  return {
    fetch,
    accountId,
    made,
    asked,
    transactions,
    requests,
    invites,
    /** The next reply to this kind of call is lost, after Mercury has done the work. */
    loseReply: (call: FakeCall) => {
      lose.add(call);
    },
    /**
     * The creator completes their invite: a recipient is made with their
     * email. `fillsRecipient: false` leaves the invite's `recipientId`
     * empty, as Mercury's documentation doesn't say it is filled.
     */
    completeInvite: (id: string, { fillsRecipient = true }: { fillsRecipient?: boolean } = {}) => {
      const invite = invites.get(id);
      if (!invite) throw new Error(`no invite ${id}`);
      const recipient = { id: next("rcp"), name: invite.name, emails: [invite.contactEmail] };
      recipients.set(recipient.id, recipient);
      invite.status = "completed";
      invite.recipientId = fillsRecipient ? recipient.id : null;
      return recipient.id;
    },
    /** The second person approves a wire in Mercury's queue: it becomes a pending transaction. */
    approve: (requestId: string) => {
      const r = requests.get(requestId);
      if (!r) throw new Error(`no request ${requestId}`);
      const t: FakeTransaction = {
        id: next("txn"),
        status: "pending",
        amount: -r.amount,
        recipientId: r.recipientId,
        counterpartyName: recipients.get(r.recipientId)?.name ?? null,
        note: r.note,
        createdAt: now(),
        postedAt: null,
      };
      transactions.set(t.id, t);
      r.status = "approved";
      r.transactionId = t.id;
      return t.id;
    },
    /** Mercury moves a transaction on: sent, or failed, cancelled, reversed or blocked. */
    settle: (id: string, status: TransactionStatus) => {
      const t = transactionOf(id);
      t.status = status;
      t.postedAt = status === "sent" ? now() : t.postedAt;
    },
    /** A store pays into the account. */
    deposit: (counterpartyName: string, dollars: number, at: Date) => {
      const t: FakeTransaction = {
        id: next("dep"),
        status: "sent",
        amount: dollars,
        recipientId: null,
        counterpartyName,
        note: null,
        createdAt: at,
        postedAt: at,
      };
      transactions.set(t.id, t);
    },
  };
};

export type FakeMercury = ReturnType<typeof fakeMercury>;
