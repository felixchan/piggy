import { replayFetch } from "@piggy/fetch";
import { describe, expect, it } from "vitest";
import { dollarsOf, MercuryRefused, mercuryApi, WIRE_PURPOSE } from "./client.ts";
import { MercurySecret } from "./connector.ts";
import { fakeMercury } from "./fake.ts";
import {
  mercuryRecordings,
  RECORDED_ACCOUNT,
  RECORDED_INVITE,
  RECORDED_REQUEST,
  RECORDED_TRANSACTION,
  refusedDuplicate,
} from "./recordings.ts";

const secret = MercurySecret.parse({ token: "secret-token:mercury_sandbox_abc123" });
const settings = { environment: "sandbox" as const, accountId: RECORDED_ACCOUNT };
const BASE = "https://api-sandbox.mercury.com/api/v1";

const client = async (extra: Parameters<typeof replayFetch>[0] = []) => {
  const replies = replayFetch([...extra, ...(await mercuryRecordings())]);
  const asked: { method: string; url: string; body: unknown }[] = [];
  const fetch = (async (input, init) => {
    asked.push({
      method: init?.method ?? "GET",
      url: String(input),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return replies(input, init);
  }) as typeof globalThis.fetch;
  return {
    api: mercuryApi({ settings, secret, fetch, signal: new AbortController().signal }),
    asked,
  };
};

const send = {
  recipientId: "rcp-0001",
  amountCents: 3400,
  idempotencyKey: "payout:p-1",
  note: "payout:p-1",
};

describe("sending", () => {
  it("sends the cents as dollars, exactly", () => {
    expect(dollarsOf(3400)).toBe(34);
    expect(dollarsOf(1)).toBe(0.01);
    expect(dollarsOf(123_456_789)).toBe(1_234_567.89);
    expect(JSON.stringify(dollarsOf(1999))).toBe("19.99");
    expect(() => dollarsOf(0)).toThrow(RangeError);
    expect(() => dollarsOf(12.5)).toThrow(RangeError);
  });

  it("sends ACH straight through, with its key and Piggy's note", async () => {
    const { api, asked } = await client();
    const made = await api.send("ach", send);
    expect(made).toMatchObject({ id: RECORDED_TRANSACTION, status: "pending", amount: -34 });
    expect(asked).toEqual([
      {
        method: "POST",
        url: `${BASE}/account/${RECORDED_ACCOUNT}/transactions`,
        body: {
          recipientId: "rcp-0001",
          amount: 34,
          paymentMethod: "ach",
          idempotencyKey: "payout:p-1",
          note: "payout:p-1",
        },
      },
    ]);
  });

  it("asks for an international wire through the approval queue, with its purpose", async () => {
    const { api, asked } = await client();
    expect(await api.requestSend(send)).toEqual({
      requestId: RECORDED_REQUEST,
      status: "pendingApproval",
      transactionId: null,
    });
    expect(asked[0]).toEqual({
      method: "POST",
      url: `${BASE}/account/${RECORDED_ACCOUNT}/request-send-money`,
      body: {
        recipientId: "rcp-0001",
        amount: 34,
        paymentMethod: "internationalWire",
        idempotencyKey: "payout:p-1",
        note: "payout:p-1",
        purpose: WIRE_PURPOSE,
      },
    });
    expect(WIRE_PURPOSE).toEqual({
      simple: { category: "contractor", additionalInfo: "Creator revenue share" },
    });
    expect(await api.request(RECORDED_REQUEST)).toMatchObject({
      status: "approved",
      transactionId: "txn-0002",
    });
  });

  it("refuses with Mercury's status and words: the 24-hour rule is a 400", async () => {
    const { api } = await client([await refusedDuplicate()]);
    const refused = await api.send("ach", send).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(MercuryRefused);
    expect(refused).toMatchObject({
      status: 400,
      message:
        "Mercury answered 400: A transaction to this recipient for this amount was made in the last 24 hours.",
    });
  });
});

describe("reading", () => {
  it("reads a transaction, the account's transactions since a day, and the recipients", async () => {
    const { api, asked } = await client();
    expect((await api.transaction(RECORDED_TRANSACTION)).status).toBe("sent");
    const all = await api.transactions(new Date("2026-08-01T15:00:00Z"));
    expect(all.map((t) => [t.id, t.amount, t.counterpartyName])).toEqual([
      ["txn-dep-0001", 412.37, "Apple Inc."],
      ["txn-0001", -34, "Maya"],
    ]);
    expect(asked.at(-1)?.url).toBe(
      `${BASE}/account/${RECORDED_ACCOUNT}/transactions?start=2026-08-01&limit=500&offset=0`,
    );
    expect(await api.recipients()).toEqual([
      { id: "rcp-0001", name: "Maya", emails: ["maya@example.com"] },
    ]);
  });

  it("makes an invite that asks for the tax form and emails the creator, then reads it back", async () => {
    const { api, asked } = await client();
    const invite = await api.invite({
      contactEmail: "maya@example.com",
      name: "Maya",
      paymentMethods: ["ach"],
      sendEmail: false,
    });
    expect(invite).toMatchObject({ id: RECORDED_INVITE, status: "created", recipientId: null });
    expect(asked[0]?.body).toEqual({
      contactEmail: "maya@example.com",
      name: "Maya",
      paymentMethods: ["ach"],
      requireTaxDocument: true,
      sendEmail: false,
    });
    expect(await api.inviteOf(RECORDED_INVITE)).toMatchObject({
      status: "completed",
      recipientId: "rcp-0001",
    });
  });
});

describe("the fake Mercury", () => {
  const at = new Date("2026-10-30T15:00:00Z");
  const opened = (fake = fakeMercury({ now: () => at })) => ({
    fake,
    api: mercuryApi({
      settings: { environment: "sandbox", accountId: fake.accountId },
      secret,
      fetch: fake.fetch,
      signal: new AbortController().signal,
    }),
  });

  it("answers a reused key 409, and the same recipient and amount within a day 400, whatever the key", async () => {
    const { api, fake } = opened();
    await api.send("ach", send);
    await expect(api.send("ach", send)).rejects.toMatchObject({ status: 409 });
    await expect(
      api.send("ach", { ...send, idempotencyKey: "payout:p-2", note: "payout:p-2" }),
    ).rejects.toMatchObject({ status: 400 });
    expect(fake.transactions.size).toBe(1);
  });

  it("loses a reply after the payment is made, as a dropped connection would", async () => {
    const { api, fake } = opened();
    fake.loseReply("send");
    await expect(api.send("ach", send)).rejects.toThrow("fetch failed");
    expect(fake.transactions.size).toBe(1);
  });
});
