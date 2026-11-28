import { z } from "zod";
import {
  authorization,
  baseOf,
  type MercurySecret,
  type MercurySettings,
  messageOf,
} from "./connector.ts";

/*
 * Mercury's API, as its documentation read on 2026-10-30. No call has been made live yet: the shapes here and the
 * recordings are shaped from Mercury's documentation, not yet recorded.
 * Where the documentation left a field open, the schema says so.
 */

/** Mercury refused a call: its status, and its words. 409 is a reused idempotency key. */
export class MercuryRefused extends Error {
  override readonly name = "MercuryRefused";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Mercury answered with a body that isn't the one its documentation shows. */
export class MercuryResponseError extends Error {
  override readonly name = "MercuryResponseError";
}

/** What a direct send may go by (Mercury's `paymentMethod`). */
export const directMethods = ["ach", "check", "domesticWire", "realTimePayment"] as const;
export type DirectMethod = (typeof directMethods)[number];

/** A transaction's statuses, as Mercury names them. */
export const transactionStatuses = [
  "pending",
  "sent",
  "cancelled",
  "failed",
  "reversed",
  "blocked",
] as const;
export type TransactionStatus = (typeof transactionStatuses)[number];

/** An invite's statuses, as Mercury names them. */
export const mercuryInviteStatuses = ["created", "completed", "expired", "declined"] as const;
export type MercuryInviteStatus = (typeof mercuryInviteStatuses)[number];

const Transaction = z.object({
  id: z.string(),
  status: z.enum(transactionStatuses),
  /** US dollars; negative for money out. */
  amount: z.number(),
  createdAt: z.string(),
  postedAt: z.string().nullish(),
  estimatedDeliveryDate: z.string().nullish(),
  counterpartyName: z.string().nullish(),
  /** Piggy's own note on a send: the payout's key, so a send whose reply was lost is found again. */
  note: z.string().nullish(),
});
export type MercuryTransaction = z.infer<typeof Transaction>;

const Transactions = z.object({ total: z.number().optional(), transactions: z.array(Transaction) });

/**
 * A request in Mercury's approval queue. The documentation names the
 * statuses `pendingApproval` and `approved`, and says an approved request
 * becomes a transaction; it doesn't show the reply's fields. So the id is
 * read as `requestId` or `id`, and the transaction's id, once approved, as
 * `transactionId` when Mercury gives one.
 */
const SendRequest = z.preprocess(
  (value) =>
    typeof value === "object" && value !== null && !("requestId" in value) && "id" in value
      ? { ...value, requestId: (value as { id: unknown }).id }
      : value,
  z.object({
    requestId: z.string(),
    status: z.string(),
    transactionId: z.string().nullish(),
  }),
);
export type MercuryRequest = z.infer<typeof SendRequest>;

const Recipient = z.object({
  id: z.string(),
  name: z.string(),
  emails: z.array(z.string()).default([]),
});
export type MercuryRecipient = z.infer<typeof Recipient>;

/**
 * An invite to Mercury's own onboarding page, where the creator enters
 * their bank details and their tax form. Whether `recipientId` is filled
 * once it is completed isn't documented: when it isn't, the recipient is
 * found by the invite's `contactEmail`.
 */
const Invite = z.object({
  id: z.string(),
  onboardingUrl: z.string(),
  status: z.enum(mercuryInviteStatuses),
  expiresAt: z.string().nullish(),
  recipientId: z.string().nullish(),
  contactEmail: z.string().nullish(),
});
export type MercuryInvite = z.infer<typeof Invite>;

/** What a call needs: the connection's settings and token, and the gentle fetch. */
export interface MercuryContext {
  settings: Pick<MercurySettings, "environment" | "accountId">;
  secret: MercurySecret;
  fetch: typeof fetch;
  signal: AbortSignal;
}

/** Whole cents as Mercury's dollars, exactly: 3400 is 34, 1 is 0.01. */
export const dollarsOf = (cents: number): number => {
  if (!Number.isInteger(cents) || cents < 1) {
    throw new RangeError(`a payment is a whole number of cents, at least 1; ${cents} isn't`);
  }
  return cents / 100;
};

/** What sending a payout gives Mercury, beside the account it is sent from. */
export interface NewSend {
  recipientId: string;
  amountCents: number;
  idempotencyKey: string;
  /** Piggy's own note: the payout's key. */
  note: string;
  /** What the creator's bank statement says. */
  externalMemo?: string;
}

/** Each international wire says why it is sent: a contractor's revenue share. */
export const WIRE_PURPOSE = {
  simple: { category: "contractor", additionalInfo: "Creator revenue share" },
} as const;

/** An invite to make: who, how they're paid, and whether Mercury emails them its link. */
export interface NewInvite {
  contactEmail: string;
  name: string;
  paymentMethods: readonly string[];
  /** False when the creators' portal shows the link instead. */
  sendEmail: boolean;
}

/** One page of the account's transactions, the most Mercury is asked for at once. */
const PAGE = 500;

/**
 * **Mercury's API, one call per function:** the token's accounts, a direct
 * send and an international wire's request, a transaction and a request
 * read back, the account's transactions, the recipients, and an invite
 * made and read back. A refusal is `MercuryRefused`; a body unlike the
 * documentation's is `MercuryResponseError`.
 */
export const mercuryApi = ({ settings, secret, fetch, signal }: MercuryContext) => {
  const base = baseOf(settings);
  const account = encodeURIComponent(settings.accountId);

  const call = async <T extends z.ZodType>(
    schema: T,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<z.output<T>> => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        authorization: authorization(secret),
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    if (!response.ok) throw new MercuryRefused(response.status, await messageOf(response));
    const read = schema.safeParse(await response.json().catch(() => undefined));
    if (!read.success) {
      throw new MercuryResponseError(
        `Mercury answered ${method} ${path.split("?")[0]} with something else: ${z.prettifyError(read.error)}`,
      );
    }
    return read.data;
  };

  return {
    /** The token's accounts. */
    accounts: async (): Promise<{ id: string }[]> =>
      (
        await call(
          z.object({ accounts: z.array(z.object({ id: z.string() })) }),
          "GET",
          "/accounts",
        )
      ).accounts,

    /**
     * **Sends money straight through** (ACH, in the US). The idempotency
     * key makes a retry answer 409, never a second payment; the same
     * recipient, account and amount within 24 hours answers 400, whatever
     * the key.
     */
    send: (method: DirectMethod, send: NewSend): Promise<MercuryTransaction> =>
      call(Transaction, "POST", `/account/${account}/transactions`, {
        recipientId: send.recipientId,
        amount: dollarsOf(send.amountCents),
        paymentMethod: method,
        idempotencyKey: send.idempotencyKey,
        note: send.note,
        ...(send.externalMemo === undefined ? {} : { externalMemo: send.externalMemo }),
      }),

    /**
     * **Asks to send an international wire,** into Mercury's approval queue,
     * where a second person approves it; it becomes a transaction then.
     */
    requestSend: (send: NewSend): Promise<MercuryRequest> =>
      call(SendRequest, "POST", `/account/${account}/request-send-money`, {
        recipientId: send.recipientId,
        amount: dollarsOf(send.amountCents),
        paymentMethod: "internationalWire",
        idempotencyKey: send.idempotencyKey,
        note: send.note,
        purpose: WIRE_PURPOSE,
        ...(send.externalMemo === undefined ? {} : { externalMemo: send.externalMemo }),
      }),

    /** A request in the approval queue, read back. */
    request: (requestId: string): Promise<MercuryRequest> =>
      call(SendRequest, "GET", `/request-send-money/${encodeURIComponent(requestId)}`),

    /** One transaction of the account. */
    transaction: (id: string): Promise<MercuryTransaction> =>
      call(Transaction, "GET", `/account/${account}/transaction/${encodeURIComponent(id)}`),

    /** The account's transactions since a moment, page after page. */
    transactions: async (since: Date): Promise<MercuryTransaction[]> => {
      const out: MercuryTransaction[] = [];
      const start = since.toISOString().slice(0, 10);
      for (let offset = 0; ; offset += PAGE) {
        const page = await call(
          Transactions,
          "GET",
          `/account/${account}/transactions?start=${start}&limit=${PAGE}&offset=${offset}`,
        );
        out.push(...page.transactions);
        if (page.transactions.length < PAGE) return out;
      }
    },

    /** Every recipient of the organization. */
    recipients: async (): Promise<MercuryRecipient[]> =>
      (await call(z.object({ recipients: z.array(Recipient) }), "GET", "/recipients")).recipients,

    recipient: (id: string): Promise<MercuryRecipient> =>
      call(Recipient, "GET", `/recipient/${encodeURIComponent(id)}`),

    /**
     * **Invites a creator to Mercury's own onboarding:** their bank details
     * and their W-9 or W-8BEN (`requireTaxDocument`). Mercury emails them
     * the link when `sendEmail` says so: the owner's own invite does; one made
     * when a creator signs, or asks for themselves, doesn't, since the
     * creators' portal shows it.
     */
    invite: (invite: NewInvite): Promise<MercuryInvite> =>
      call(Invite, "POST", "/recipients/invites", {
        contactEmail: invite.contactEmail,
        name: invite.name,
        paymentMethods: invite.paymentMethods,
        requireTaxDocument: true,
        sendEmail: invite.sendEmail,
      }),

    /** An invite read back: its status, and its recipient once complete. */
    inviteOf: (id: string): Promise<MercuryInvite> =>
      call(Invite, "GET", `/recipients/invites/${encodeURIComponent(id)}`),
  };
};

export type MercuryApi = ReturnType<typeof mercuryApi>;
