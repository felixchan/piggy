import { payoutBatchProposal } from "@piggy/api/proposals";
import { mercuryApi, mercuryPayouts } from "@piggy/connector-mercury";
import { type FakeMercury, fakeMercury } from "@piggy/connector-mercury/fake";
import { PAYOUT_BATCH, type PaymentMethod, PayoutBatchPayload, payoutKey } from "@piggy/creators";
import {
  type Connection,
  connect,
  creators,
  emails,
  money,
  type Proposal,
  payouts,
  posts,
  projects,
  proposals,
  tasks,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runRules } from "./creators/rules.ts";
import { payoutNotices } from "./payouts/notices.ts";
import { syncPayees } from "./payouts/payees.ts";
import { proposePayouts } from "./payouts/propose.ts";
import type { PayoutsFor } from "./payouts/provider.ts";
import { sendPayouts, trackPayouts } from "./payouts/send.ts";

const DAY_MS = 86_400_000;
/**
 * Payday, the 15th, at 09:00 in Chicago (14:00 UTC in October). Years
 * ahead: a proposal lapses by the database's own clock, so one made at a
 * moment already past would lapse at once.
 */
const NOW = new Date("2036-10-15T14:00:00.000Z");
const NEXT_PAYDAY = new Date("2036-11-15T15:00:00.000Z");

let connection: Connection;
const db = () => connection.db;

beforeAll(async () => {
  connection = connect(await freshDatabase("worker_payouts"));
});
afterAll(() => connection?.close());

/** Every line the worker logs, to read what it said. */
const logged: { message: string; data?: Record<string, unknown> }[] = [];
const log = (message: string, data?: Record<string, unknown>) => {
  logged.push({ message, data });
};

/** A project's payouts: Mercury, the provider, its real client over the fake's fetch. */
const mercuryOf =
  (fake: FakeMercury): PayoutsFor =>
  async (_, signal) => ({
    provider: mercuryPayouts,
    account: mercuryPayouts.open({
      settings: {
        environment: "sandbox",
        accountId: fake.accountId,
        storeNames: ["Apple", "Google"],
      },
      secret: { token: "secret-token:mercury_sandbox_test" },
      fetch: fake.fetch,
      signal,
    }),
  });

/** The owner's zone in these tests. */
const zone = "America/Chicago";

/** The jobs over one fake Mercury, at one moment. */
const jobs = (fake: FakeMercury, at = NOW) => {
  const notices = payoutNotices({ db: db(), wake: async () => {}, now: () => at });
  const deps = { db: db(), payoutsFor: mercuryOf(fake), notices, log, zone, now: () => at };
  const sent: string[] = [];
  return {
    sync: syncPayees(deps),
    propose: proposePayouts(deps),
    send: sendPayouts(deps),
    track: trackPayouts({
      ...deps,
      queue: {
        sendPayouts: async (projectId) => {
          sent.push(projectId);
        },
      },
    }),
    sent,
  };
};

/** A project with its creator program on, paying on the 15th. */
const programOn = async (slug: string, payday = 15) => {
  const project = await projects.create(db(), {
    slug,
    name: slug,
    hue: "amber",
    context: { countries: ["us", "au"], competitors: [], terms: [] },
  });
  await creators.updateProgram(db(), project.id, project.context.countries, {
    enabled: true,
    payday,
  });
  return project.id;
};

/**
 * A creator brought one subscriber, with earnings lines of these cents,
 * each payable this many days before now (negative: not yet).
 */
const creatorWith = async (
  projectId: string,
  name: string,
  country: string,
  lines: { cents: number; payableDaysAgo: number }[],
) => {
  const made = await creators.create(db(), {
    projectId,
    name,
    email: `${name.toLowerCase()}@example.com`,
    country,
    emailSourceUrl: null,
    foundBy: null,
    channels: [
      {
        platform: "tiktok",
        handle: `${name}-${projectId.slice(0, 8)}`,
        url: `https://tiktok.com/@${name}`,
      },
    ],
  });
  const subscriber = `${made.id}-subscriber`;
  await money.attribute(db(), projectId, [
    {
      subscriber,
      creatorId: made.id,
      source: "offer",
      eventId: `${made.id}-redeemed`,
      attributedAt: new Date(NOW.getTime() - 200 * DAY_MS),
    },
  ]);
  const attribution = (await money.attributions(db(), projectId)).find(
    (row) => row.subscriber === subscriber,
  );
  await money.earn(
    db(),
    lines.map((line, i) => ({
      attributionId: attribution?.id ?? "",
      eventId: `${made.id}-e${i}`,
      type: line.cents < 0 ? "refunded" : "renewed",
      proceedsCents: Math.abs(line.cents) * 2,
      shareBps: 5000,
      amountCents: line.cents,
      occurredAt: new Date(NOW.getTime() - (line.payableDaysAgo + 45) * DAY_MS),
      payableAt: new Date(NOW.getTime() - line.payableDaysAgo * DAY_MS),
    })),
  );
  return made;
};

/** A creator whose Mercury invite is made and completed: Mercury can pay them. */
const payeeReady = async (
  fake: FakeMercury,
  creator: { id: string; projectId: string },
  method: PaymentMethod,
) => {
  await payouts.ask(db(), creator.id, method);
  await jobs(fake).sync({ projectId: creator.projectId });
  const [payee] = await payouts.payees(db(), [creator.id]);
  fake.completeInvite(payee?.inviteId ?? "");
  await jobs(fake).sync({ projectId: creator.projectId });
  return (await payouts.payees(db(), [creator.id]))[0];
};

const waitingBatch = async (projectId: string) =>
  proposals.waitingOf(db(), projectId, PAYOUT_BATCH);

/** The owner's click: the kind's apply inside the approval's transaction. */
const approve = (proposal: Proposal, note = "") =>
  proposals.approve(db(), proposal.id, note, (tx, waiting) =>
    payoutBatchProposal.apply(
      // The batch reaches nothing but its transaction and the note.
      { db: tx, note, pagesUrl: null, references: { sign: () => "", read: () => undefined } },
      waiting,
      null,
    ),
  );

const linesOf = (creatorId: string) => money.lines(db(), [creatorId]);

describe("payouts.propose, on payday", () => {
  const fake = fakeMercury({ now: () => NOW });
  let projectId: string;
  let maya: Awaited<ReturnType<typeof creatorWith>>;
  let ava: Awaited<ReturnType<typeof creatorWith>>;
  let sol: Awaited<ReturnType<typeof creatorWith>>;

  beforeAll(async () => {
    projectId = await programOn("payday");
    maya = await creatorWith(projectId, "Maya", "us", [
      { cents: 1700, payableDaysAgo: 30 },
      { cents: 1700, payableDaysAgo: 0 },
      // Still in its hold: left for a later batch.
      { cents: 1700, payableDaysAgo: -1 },
    ]);
    ava = await creatorWith(projectId, "Ava", "au", [{ cents: 3000, payableDaysAgo: 10 }]);
    sol = await creatorWith(projectId, "Sol", "us", [{ cents: 9000, payableDaysAgo: 10 }]);
    await payeeReady(fake, maya, "ach");
    await payeeReady(fake, ava, "internationalWire");
    // Another project, paying on the 28th: its payday hasn't come this month.
    const other = await programOn("payday-late", 28);
    await creatorWith(other, "Kim", "us", [{ cents: 5000, payableDaysAgo: 10 }]);
  });

  it("makes one proposal for the project whose payday it is, with each creator's payout", async () => {
    await jobs(fake).propose({});
    const batch = await waitingBatch(projectId);
    expect(batch).toMatchObject({ kind: "payout_batch", proposedBy: null, status: "waiting" });
    const payload = PayoutBatchPayload.parse(batch?.payload);
    expect(payload.period).toBe("2036-10");
    expect(
      payload.payouts.map((p) => [p.creatorName, p.amountCents, p.paymentMethod, p.lineIds.length]),
    ).toEqual([
      ["Ava", 3000, "internationalWire", 1],
      ["Maya", 3400, "ach", 2],
    ]);
    expect(batch?.summary).toBe("Payouts for 2036-10: $64.00 to 2 creators");
    const other = await projects.bySlug(db(), "payday-late");
    expect(await waitingBatch(other?.id ?? "")).toBeUndefined();
  });

  it("holds a creator with payable lines and no tax form on file, with no_tax_form", async () => {
    const payload = PayoutBatchPayload.parse((await waitingBatch(projectId))?.payload);
    expect(payload.carried).toEqual([
      {
        creatorId: sol.id,
        creatorName: "Sol",
        amountCents: 9000,
        lines: 1,
        why: "held",
        reason: "No tax form on file with Mercury",
      },
    ]);
    expect((await posts.holds(db(), [sol.id])).map((h) => h.reason)).toEqual(["no_tax_form"]);
  });

  it("carries the check, too early to tell with no store deposits", async () => {
    const payload = PayoutBatchPayload.parse((await waitingBatch(projectId))?.payload);
    expect(payload.check).toMatchObject({ verdict: "too_early", deposits: 0, driftBps: null });
  });

  it("makes no second batch while one waits", async () => {
    const before = (await proposals.ofKind(db(), projectId, PAYOUT_BATCH)).length;
    await jobs(fake).propose({ projectId });
    expect((await proposals.ofKind(db(), projectId, PAYOUT_BATCH)).length).toBe(before);
    expect(logged.at(-1)).toMatchObject({
      message: "no batch proposed",
      data: { projectId, reason: "a batch waits on the owner" },
    });
  });

  it("is approved in one transaction: a payout per creator, every line linked, each statement", async () => {
    const batch = await waitingBatch(projectId);
    expect(await approve(batch as Proposal)).toMatchObject({ decided: { status: "approved" } });
    const made = await payouts.inStatus(db(), projectId, ["approved"]);
    expect(made.map((p) => [p.creatorId, p.amountCents, p.paymentMethod, p.period])).toEqual(
      expect.arrayContaining([
        [maya.id, 3400, "ach", "2036-10"],
        [ava.id, 3000, "internationalWire", "2036-10"],
      ]),
    );
    expect(made).toHaveLength(2);
    const mayaPayout = made.find((p) => p.creatorId === maya.id);
    expect((await linesOf(maya.id)).map((l) => l.payoutId)).toEqual([
      mayaPayout?.id,
      mayaPayout?.id,
      null,
    ]);
    expect((await linesOf(sol.id)).map((l) => l.payoutId)).toEqual([null]);
    const statements = await payouts.statements(
      db(),
      made.map((p) => p.id),
    );
    expect(statements.find((s) => s.creatorId === maya.id)).toMatchObject({
      period: "2036-10",
      paymentsCents: 3400,
      refundsCents: 0,
      amountCents: 3400,
      lines: 2,
      sentAt: null,
    });
  });

  it("writes nothing when a line was paid meanwhile: the approval is all or none", async () => {
    const lone = await programOn("all-or-none");
    const kim = await creatorWith(lone, "Kim", "us", [
      { cents: 2000, payableDaysAgo: 10 },
      { cents: 2000, payableDaysAgo: 5 },
    ]);
    const joe = await creatorWith(lone, "Joe", "us", [{ cents: 4000, payableDaysAgo: 10 }]);
    await payeeReady(fake, kim, "ach");
    await payeeReady(fake, joe, "ach");
    await jobs(fake).propose({ projectId: lone });
    const batch = (await waitingBatch(lone)) as Proposal;
    // One of Kim's lines is paid by another batch before the owner approves this one.
    const [line] = await linesOf(kim.id);
    await db().transaction((tx) =>
      payouts.approveBatch(tx, {
        projectId: lone,
        proposalId: batch.id,
        period: "2036-09",
        payouts: [
          {
            creatorId: kim.id,
            amountCents: 2000,
            paymentMethod: "ach",
            lineIds: [line?.id ?? ""],
            paymentsCents: 2000,
            refundsCents: 0,
          },
        ],
      }),
    );
    await expect(approve(batch)).rejects.toThrow("paid, or changed, since it was proposed");
    expect((await payouts.inStatus(db(), lone, ["approved"])).map((p) => p.period)).toEqual([
      "2036-09",
    ]);
    expect((await linesOf(joe.id)).map((l) => l.payoutId)).toEqual([null]);
  });
});

describe("payouts.propose, catching up", () => {
  const fake = fakeMercury({ now: () => NOW });

  it("proposes on a day after payday for a month with no batch yet, and only once", async () => {
    // Payday was the 10th; its run failed, so October has no batch on the 15th.
    const projectId = await programOn("payday-missed", 10);
    const maya = await creatorWith(projectId, "Maya", "us", [{ cents: 3400, payableDaysAgo: 20 }]);
    await payeeReady(fake, maya, "ach");
    await jobs(fake).propose({});
    const batch = await waitingBatch(projectId);
    expect(PayoutBatchPayload.parse(batch?.payload).period).toBe("2036-10");
    await approve(batch as Proposal);
    // The next morning, October has its batch: nothing more is proposed.
    const before = (await proposals.ofKind(db(), projectId, PAYOUT_BATCH)).length;
    await jobs(fake, new Date(NOW.getTime() + DAY_MS)).propose({});
    expect((await proposals.ofKind(db(), projectId, PAYOUT_BATCH)).length).toBe(before);
  });
});

describe("payouts.send and payouts.track, against a fake Mercury", () => {
  /** A project whose one batch is approved: Maya by ACH, Ava by wire. */
  const approved = async (slug: string, fake: FakeMercury, who: [string, string][]) => {
    const projectId = await programOn(slug);
    const made = [];
    for (const [name, country] of who) {
      const creator = await creatorWith(projectId, name, country, [
        { cents: 3400, payableDaysAgo: 10 },
      ]);
      await payeeReady(fake, creator, country === "us" ? "ach" : "internationalWire");
      made.push(creator);
    }
    await jobs(fake).propose({ projectId });
    await approve((await waitingBatch(projectId)) as Proposal);
    const of = async (creatorId: string) => (await payouts.ofCreators(db(), [creatorId]))[0];
    return { projectId, creators: made, of };
  };

  it("sends ACH straight through and puts a wire in Mercury's approval queue, one key each", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const {
      projectId,
      creators: [maya, ava],
      of,
    } = await approved("send-both", fake, [
      ["Maya", "us"],
      ["Ava", "au"],
    ]);
    await jobs(fake).send({ projectId });
    const mayas = await of(maya?.id ?? "");
    const avas = await of(ava?.id ?? "");
    expect(mayas).toMatchObject({ status: "pending", requestId: null });
    expect(fake.transactions.get(mayas?.transactionId ?? "")).toMatchObject({
      amount: -34,
      note: payoutKey(mayas?.id ?? ""),
    });
    expect(avas).toMatchObject({ status: "awaiting_approval", transactionId: null });
    expect(fake.requests.get(avas?.requestId ?? "")).toMatchObject({
      status: "pendingApproval",
      amount: 34,
    });
    expect(fake.made).toMatchObject({ send: 1, request: 1 });
    // Sent again, nothing is: neither is approved any longer.
    await jobs(fake).send({ projectId });
    expect(fake.made).toMatchObject({ send: 1, request: 1 });
  });

  it("pays nothing twice when the reply is lost: the retry's 409 is read back", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const {
      projectId,
      creators: [maya],
      of,
    } = await approved("send-lost", fake, [["Maya", "us"]]);
    fake.loseReply("send");
    await expect(jobs(fake).send({ projectId })).rejects.toThrow("fetch failed");
    expect((await of(maya?.id ?? ""))?.status).toBe("sending");
    expect(fake.transactions.size).toBe(1);
    // The job's retry: the same key, Mercury's 409, the first transaction found by its note.
    await jobs(fake).send({ projectId });
    const payout = await of(maya?.id ?? "");
    expect(payout).toMatchObject({ status: "pending", error: null });
    expect(fake.made.send).toBe(2);
    expect(fake.transactions.size).toBe(1);
    expect(payout?.transactionId).toBe([...fake.transactions.keys()][0]);
  });

  it("asks for a wire once when its reply is lost, and finds it by its note once approved", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const {
      projectId,
      creators: [ava],
      of,
    } = await approved("wire-lost", fake, [["Ava", "au"]]);
    fake.loseReply("request");
    await expect(jobs(fake).send({ projectId })).rejects.toThrow("fetch failed");
    await jobs(fake).send({ projectId });
    expect(await of(ava?.id ?? "")).toMatchObject({ status: "awaiting_approval", requestId: null });
    expect(fake.requests.size).toBe(1);
    await jobs(fake).track({ projectId });
    expect((await of(ava?.id ?? ""))?.status).toBe("awaiting_approval");
    fake.approve([...fake.requests.keys()][0] ?? "");
    await jobs(fake).track({ projectId });
    expect((await of(ava?.id ?? ""))?.status).toBe("pending");
  });

  it("fails a payout Mercury refuses under its 24-hour rule, with its words, and doesn't retry it", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const {
      projectId,
      creators: [maya],
      of,
    } = await approved("send-24h", fake, [["Maya", "us"]]);
    const [payee] = await payouts.payees(db(), [maya?.id ?? ""]);
    // The same recipient and amount, sent from Mercury by another hand an hour ago.
    await mercuryApi({
      settings: { environment: "sandbox", accountId: fake.accountId },
      secret: { token: "secret-token:mercury_sandbox_test" },
      fetch: fake.fetch,
      signal: new AbortController().signal,
    }).send("ach", {
      recipientId: payee?.recipientId ?? "",
      amountCents: 3400,
      idempotencyKey: "by-hand",
      note: "by hand",
    });
    await jobs(fake).send({ projectId });
    const payout = await of(maya?.id ?? "");
    expect(payout).toMatchObject({
      status: "failed",
      error:
        "Mercury answered 400: A transaction to this recipient for this amount was made in the last 24 hours.",
    });
    expect((await linesOf(maya?.id ?? "")).map((l) => l.payoutId)).toEqual([null]);
    await jobs(fake).send({ projectId });
    await jobs(fake).track({ projectId });
    expect(fake.made.send).toBe(2);
  });

  it("follows a wire from pendingApproval to approved to sent", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const {
      projectId,
      creators: [ava],
      of,
    } = await approved("track-wire", fake, [["Ava", "au"]]);
    const { track, send } = jobs(fake);
    await send({ projectId });
    await track({ projectId });
    const waiting = await of(ava?.id ?? "");
    expect(waiting?.status).toBe("awaiting_approval");
    const transactionId = fake.approve(waiting?.requestId ?? "");
    await track({ projectId });
    expect(await of(ava?.id ?? "")).toMatchObject({
      status: "pending",
      transactionId,
      sentAt: null,
    });
    fake.settle(transactionId, "sent");
    await track({ projectId });
    expect(await of(ava?.id ?? "")).toMatchObject({ status: "sent", sentAt: NOW });
  });

  it("lets a failed payout's lines go, and the next batch pays them", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const {
      projectId,
      creators: [maya],
      of,
    } = await approved("track-failed", fake, [["Maya", "us"]]);
    await jobs(fake).send({ projectId });
    const pending = await of(maya?.id ?? "");
    const lineIds = (await linesOf(maya?.id ?? "")).map((l) => l.id);
    fake.settle(pending?.transactionId ?? "", "reversed");
    await jobs(fake).track({ projectId });
    expect(await of(maya?.id ?? "")).toMatchObject({
      status: "failed",
      error: "Mercury says the transaction is reversed",
    });
    expect((await linesOf(maya?.id ?? "")).map((l) => l.payoutId)).toEqual([null]);
    // Next month's payday: the same lines, in a new batch.
    await jobs(fake, NEXT_PAYDAY).propose({});
    const next = PayoutBatchPayload.parse((await waitingBatch(projectId))?.payload);
    expect(next.period).toBe("2036-11");
    expect(next.payouts.map((p) => p.lineIds)).toEqual([lineIds]);
  });

  it("sends the statement once a payout is sent, and reads a sent payout again for 30 days", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const {
      projectId,
      creators: [maya],
      of,
    } = await approved("track-reversed", fake, [["Maya", "us"]]);
    await jobs(fake).send({ projectId });
    const pending = await of(maya?.id ?? "");
    fake.settle(pending?.transactionId ?? "", "sent");
    await jobs(fake).track({ projectId });
    const sent = await of(maya?.id ?? "");
    expect(sent).toMatchObject({ status: "sent" });
    const [statement] = await payouts.statements(db(), [sent?.id ?? ""]);
    expect(statement?.sentAt).toEqual(NOW);
    const mail = await emails.ofCreator(db(), maya?.id ?? "");
    expect(mail.map((m) => [m.kind, m.key, m.to, m.status])).toEqual([
      ["statement", `statement:${statement?.id}`, "maya@example.com", "queued"],
    ]);
    expect(mail[0]?.textBody).toContain("Paid: $34.00");
    // Read again: still sent, nothing written twice.
    await jobs(fake).track({ projectId });
    expect((await emails.ofCreator(db(), maya?.id ?? "")).length).toBe(1);

    // Two weeks on, the bank returns it: the payout fails, says so, and lets its lines go.
    fake.settle(pending?.transactionId ?? "", "reversed");
    await jobs(fake, new Date(NOW.getTime() + 14 * DAY_MS)).track({});
    expect(await of(maya?.id ?? "")).toMatchObject({
      status: "failed",
      sentAt: NOW,
      error: "Mercury says the transaction is reversed, after it was sent",
    });
    expect((await linesOf(maya?.id ?? "")).map((l) => l.payoutId)).toEqual([null]);
    expect((await emails.ofCreator(db(), maya?.id ?? "")).map((m) => m.kind)).toEqual([
      "payout_failed",
      "statement",
    ]);
  });

  it("stops reading a sent payout after 30 days", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const {
      projectId,
      creators: [maya],
      of,
    } = await approved("track-old", fake, [["Maya", "us"]]);
    await jobs(fake).send({ projectId });
    const pending = await of(maya?.id ?? "");
    fake.settle(pending?.transactionId ?? "", "sent");
    await jobs(fake).track({ projectId });
    fake.settle(pending?.transactionId ?? "", "reversed");
    await jobs(fake, new Date(NOW.getTime() + 31 * DAY_MS)).track({ projectId });
    expect(await of(maya?.id ?? "")).toMatchObject({ status: "sent" });
  });

  it("asks for the payouts to be sent again while any is approved or sending", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const { projectId } = await approved("track-resend", fake, [["Maya", "us"]]);
    const { track, sent } = jobs(fake);
    await track({ projectId });
    expect(sent).toEqual([projectId]);
  });
});

describe("payees.sync", () => {
  it("asks Mercury to email the owner's own invite, and never the one a creator's signature makes", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const projectId = await programOn("invite-emailed");
    const ownersAsk = await creatorWith(projectId, "Ana", "us", [
      { cents: 3400, payableDaysAgo: 10 },
    ]);
    const signed = await creatorWith(projectId, "Bo", "us", [{ cents: 3400, payableDaysAgo: 10 }]);
    await payouts.ask(db(), ownersAsk.id, "ach");
    await payouts.ask(db(), signed.id, "ach", { sendEmail: false });
    await jobs(fake).sync({ projectId });
    const sent = [...fake.invites.values()].map((invite) => [invite.name, invite.sendEmail]);
    expect(sent.sort()).toEqual([
      ["Ana", true],
      ["Bo", false],
    ]);
  });

  it("makes the invite, then records the recipient on completion, filled in on the invite", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const projectId = await programOn("invite-filled");
    const maya = await creatorWith(projectId, "Maya", "us", [{ cents: 3400, payableDaysAgo: 10 }]);
    await payouts.ask(db(), maya.id, "ach");
    await jobs(fake).sync({ projectId });
    const [made] = await payouts.payees(db(), [maya.id]);
    expect(made).toMatchObject({ inviteStatus: "created", recipientId: null });
    expect(made?.onboardingUrl).toMatch(/^https:\/\//);
    expect(fake.made.invite).toBe(1);
    // Read again before the creator has done anything: nothing changes, nothing more is made.
    await jobs(fake).sync({});
    expect((await payouts.payees(db(), [maya.id]))[0]?.inviteStatus).toBe("created");
    expect(fake.made.invite).toBe(1);
    const recipientId = fake.completeInvite(made?.inviteId ?? "");
    await jobs(fake).sync({});
    expect((await payouts.payees(db(), [maya.id]))[0]).toMatchObject({
      inviteStatus: "completed",
      recipientId,
      taxFormOnFileAt: NOW,
      // A W-9 doesn't run out.
      taxFormExpiresAt: null,
    });
    expect(
      logged.find((l) => l.message === "invite completed" && l.data?.creatorId === maya.id),
    ).toMatchObject({ data: { recipient: "on the invite" } });
  });

  it("finds the recipient by the invite's email when Mercury leaves it off, and closes the hold", async () => {
    const fake = fakeMercury({ now: () => NOW });
    const projectId = await programOn("invite-by-email");
    const ava = await creatorWith(projectId, "Ava", "au", [{ cents: 3400, payableDaysAgo: 10 }]);
    // Payday comes before her invite: she is held for her tax form.
    await jobs(fake).propose({ projectId });
    expect((await posts.holds(db(), [ava.id])).map((h) => h.reason)).toEqual(["no_tax_form"]);
    await payouts.ask(db(), ava.id, "internationalWire");
    await jobs(fake).sync({ projectId });
    const [made] = await payouts.payees(db(), [ava.id]);
    const recipientId = fake.completeInvite(made?.inviteId ?? "", { fillsRecipient: false });
    await jobs(fake).sync({ projectId });
    expect((await payouts.payees(db(), [ava.id]))[0]).toMatchObject({
      inviteStatus: "completed",
      recipientId,
      taxFormOnFileAt: NOW,
      // A W-8BEN runs out three years on.
      taxFormExpiresAt: new Date("2039-10-15T14:00:00.000Z"),
    });
    expect(
      logged.find((l) => l.message === "invite completed" && l.data?.creatorId === ava.id),
    ).toMatchObject({ data: { recipient: "by email" } });
    expect(await posts.holds(db(), [ava.id])).toEqual([]);
  });
});

describe("renew_tax_form", () => {
  it("makes its task once, 60 days before a W-8BEN runs out, and none further out", async () => {
    const projectId = await programOn("renew");
    const soon = await creatorWith(projectId, "Ava", "au", []);
    const later = await creatorWith(projectId, "Lou", "nz", []);
    for (const [creator, days] of [
      [soon, 59],
      [later, 61],
    ] as const) {
      const payee = await payouts.ask(db(), creator.id, "internationalWire");
      await payouts.completed(db(), payee.id, {
        recipientId: `rcp-${creator.name}`,
        taxFormOnFileAt: new Date(NOW.getTime() - 1000 * DAY_MS),
        taxFormExpiresAt: new Date(NOW.getTime() + days * DAY_MS),
      });
    }
    const run = runRules({ db: db(), log, now: () => NOW });
    await run();
    await run();
    const made = (await tasks.list(db())).filter((t) => t.kind === "renew_tax_form");
    expect(made.map((t) => [t.title, t.payload, t.dueAt])).toEqual([
      ["Renew Ava's W-8BEN", { creator: soon.id }, new Date(NOW.getTime() - DAY_MS)],
    ]);
  });
});
