import type { Recording } from "@piggy/core";

/** What every Mercury recording is, until the rehearsal's first sandbox call replaces it. */
export const MERCURY_RECORDED = "shaped from Mercury's documentation, not yet recorded";

/** The sandbox, where the recordings are. */
const SANDBOX = "https://api-sandbox.mercury.com/api/v1";

/** The recorded account, its invite, its recipient, a payout's transaction and a wire's request. */
export const RECORDED_ACCOUNT = "9d6f2c1e-7a3b-4c5d-8e9f-0a1b2c3d4e5f";
export const RECORDED_INVITE = "inv-0001";
export const RECORDED_RECIPIENT = "rcp-0001";
export const RECORDED_TRANSACTION = "txn-0001";
export const RECORDED_REQUEST = "req-0001";

const fixture = async (loaded: Promise<{ default: unknown }>) => (await loaded).default;
const at = (path: string) => `${SANDBOX}${path}`;

/**
 * **Mercury's replies, shaped from Mercury's documentation, not yet
 * recorded** (`fixtures/README.md`): the token's accounts; an invite made,
 * then read back completed with its recipient; the recipients; a payout
 * sent, pending, then read back sent; the account's transactions, with one
 * of Apple's deposits; and a wire's request, pending, then approved. Each
 * answers any request at its address, so the smoke's one payout reads them
 * in order.
 */
export const mercuryRecordings = async (): Promise<Recording[]> => [
  {
    url: at("/accounts"),
    body: await fixture(import("../fixtures/accounts.json", { with: { type: "json" } })),
  },
  {
    url: at("/recipients/invites"),
    status: 201,
    body: await fixture(import("../fixtures/invite-created.json", { with: { type: "json" } })),
  },
  {
    url: at(`/recipients/invites/${RECORDED_INVITE}`),
    body: await fixture(import("../fixtures/invite-completed.json", { with: { type: "json" } })),
  },
  {
    url: at("/recipients"),
    body: await fixture(import("../fixtures/recipients.json", { with: { type: "json" } })),
  },
  {
    url: at(`/account/${RECORDED_ACCOUNT}/transactions`),
    sent: { paymentMethod: "ach" },
    body: await fixture(import("../fixtures/transaction-sent.json", { with: { type: "json" } })),
  },
  {
    url: at(`/account/${RECORDED_ACCOUNT}/transactions`),
    body: await fixture(import("../fixtures/transactions.json", { with: { type: "json" } })),
  },
  {
    url: at(`/account/${RECORDED_ACCOUNT}/transaction/${RECORDED_TRANSACTION}`),
    body: await fixture(import("../fixtures/transaction-settled.json", { with: { type: "json" } })),
  },
  {
    url: at(`/account/${RECORDED_ACCOUNT}/request-send-money`),
    body: await fixture(import("../fixtures/request-pending.json", { with: { type: "json" } })),
  },
  {
    url: at(`/request-send-money/${RECORDED_REQUEST}`),
    body: await fixture(import("../fixtures/request-approved.json", { with: { type: "json" } })),
  },
];

/**
 * Mercury refusing a second ACH payment to the recorded recipient for the
 * same amount within 24 hours; put ahead of the others, it answers such a
 * send.
 */
export const refusedDuplicate = async (): Promise<Recording> => ({
  url: at(`/account/${RECORDED_ACCOUNT}/transactions`),
  sent: { paymentMethod: "ach", recipientId: RECORDED_RECIPIENT },
  status: 400,
  body: await fixture(import("../fixtures/error-duplicate.json", { with: { type: "json" } })),
});
