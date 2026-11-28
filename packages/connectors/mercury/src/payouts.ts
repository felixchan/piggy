import {
  definePayoutProvider,
  type PaymentState,
  type ProviderInvite,
  type ProviderRequest,
  type ProviderTransaction,
} from "@piggy/creators";
import {
  type DirectMethod,
  directMethods,
  type MercuryInvite,
  MercuryRefused,
  type MercuryRequest,
  type MercuryTransaction,
  mercuryApi,
  type TransactionStatus,
} from "./client.ts";
import { mercury } from "./connector.ts";

/**
 * **Mercury as the creator program's payout provider:** its declaration
 * (ACH in the US with a W-9, an international wire abroad with a W-8BEN,
 * the 1099-NEC at $2,000, US dollars), and its API in the contract's terms.
 */

/** What each of Mercury's transaction statuses makes of a payout: one row each. */
const transactionStates: Record<TransactionStatus, PaymentState> = {
  pending: "pending",
  sent: "sent",
  cancelled: "failed",
  failed: "failed",
  reversed: "failed",
  blocked: "failed",
};

/**
 * What a request's status in Mercury's approval queue makes of a wire: it
 * waits while pending, follows its transaction once approved, and any
 * other status Mercury names (a rejection) fails it with that word.
 */
const requestOutcomes: Readonly<Record<string, ProviderRequest["outcome"]>> = {
  pendingApproval: "waits",
  approved: "approved",
};

/** Mercury's dollars as whole cents. */
const centsOf = (dollars: number): number => Math.round(dollars * 100);

const transactionOf = (tx: MercuryTransaction): ProviderTransaction => ({
  id: tx.id,
  state: transactionStates[tx.status],
  status: tx.status,
  amountCents: centsOf(tx.amount),
  counterparty: tx.counterpartyName ?? null,
  note: tx.note ?? null,
  createdAt: new Date(tx.createdAt),
  postedAt: tx.postedAt ? new Date(tx.postedAt) : null,
});

const requestOf = (request: MercuryRequest): ProviderRequest => ({
  id: request.requestId,
  outcome: requestOutcomes[request.status] ?? "refused",
  status: request.status,
  transactionId: request.transactionId ?? null,
});

const inviteOf = (invite: MercuryInvite): ProviderInvite => ({
  id: invite.id,
  onboardingUrl: invite.onboardingUrl,
  status: invite.status,
  recipientId: invite.recipientId ?? null,
  contactEmail: invite.contactEmail ?? null,
});

const isDirect = (method: string): method is DirectMethod =>
  (directMethods as readonly string[]).includes(method);

export const mercuryPayouts = definePayoutProvider(mercury, {
  declaration: {
    summary: "ACH in the US, a wire abroad after Mercury's second approval.",
    /**
     * **The ways Mercury pays, each a row:** the tax form its invite
     * collects, and how it sends: ACH straight through by API, an
     * international wire into Mercury's approval queue.
     */
    methods: {
      ach: { title: "ACH", taxForm: "w9", route: "direct" },
      internationalWire: { title: "International wire", taxForm: "w8ben", route: "approval" },
    },
    methodByCountry: { us: "ach" },
    abroad: "internationalWire",
    /** A W-8BEN stays valid three years; a W-9 until something changes, and its holder gets a 1099-NEC. */
    taxForms: {
      w9: { title: "W-9", validYears: null, yearEnd: true },
      w8ben: { title: "W-8BEN", validYears: 3, yearEnd: false },
    },
    /** Mercury files the year before's 1099s in January. */
    yearEnd: {
      form: "1099-NEC",
      one: "1099",
      many: "1099s",
      month: 1,
      defaultThresholdCents: 200_000,
      thresholdLine:
        "A US creator paid this much in a calendar year gets a 1099-NEC, which Mercury files: $2,000 from 2026.",
      filesLine:
        "Mercury files a 1099-NEC for each US creator paid {threshold} or more in {year}. Press File in Mercury for these:",
      noneLine: "No US creator was paid {threshold} or more in {year}: nothing to file.",
    },
    currencies: ["USD"],
  },
  open: (ctx) => {
    const api = mercuryApi(ctx);
    return {
      send: async (method, send) => {
        if (!isDirect(method))
          throw new Error(`Mercury sends ${method} only by its approval queue`);
        return transactionOf(await api.send(method, send));
      },
      requestSend: async (_, send) => requestOf(await api.requestSend(send)),
      request: async (id) => requestOf(await api.request(id)),
      transaction: async (id) => transactionOf(await api.transaction(id)),
      transactions: async (since) => (await api.transactions(since)).map(transactionOf),
      recipients: () => api.recipients(),
      invite: async (invite) =>
        inviteOf(
          await api.invite({
            contactEmail: invite.contactEmail,
            name: invite.name,
            paymentMethods: [invite.paymentMethod],
            sendEmail: invite.sendEmail,
          }),
        ),
      inviteOf: async (id) => inviteOf(await api.inviteOf(id)),
      storeNames: ctx.settings.storeNames,
    };
  },
  /** A reused key's 409 is read back; every other 4xx but 429 (wait) is final. */
  refusalOf: (error) => {
    if (!(error instanceof MercuryRefused)) return null;
    if (error.status === 409) return "reused";
    return error.status >= 400 && error.status < 500 && error.status !== 429 ? "final" : null;
  },
});
