import {
  PAYOUT_BATCH,
  type PayoutBatchPayload,
  type StoreCheckVerdict,
  storeCheckVerdicts,
} from "@piggy/creators";
import {
  type Connection,
  codes,
  connect,
  creators,
  money,
  payouts,
  projects,
  proposals,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { payoutBatchProposal } from "./proposals/index.ts";
import { quietQueue, TEST_ZONE, testServices } from "./testing.ts";
import { payoutsPage } from "./work/payouts.ts";

const DAY_MS = 86_400_000;
const NOW = new Date();

let connection: Connection;
let app: ReturnType<typeof createApp>;
let projectId: string;
/** What the routes and approvals asked the worker for, in order. */
const asked: string[] = [];

const request = async <T>(method: string, path: string, body?: unknown) => {
  const response = await app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as T };
};

beforeAll(async () => {
  connection = connect(await freshDatabase("api_payouts"));
  app = createApp(
    testServices(connection.db, {
      queue: {
        ...quietQueue,
        sendPayeesSync: async (id) => {
          asked.push(`payees ${id}`);
        },
        sendPayouts: async (id) => {
          asked.push(`payouts ${id}`);
        },
        sendCodesSweep: async (id) => {
          asked.push(`sweep ${id}`);
        },
      },
    }),
  );
  projectId = (
    await projects.create(connection.db, {
      slug: "tidewise",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us", "au"], competitors: [], terms: [] },
    })
  ).id;
});
afterAll(() => connection?.close());

/** A creator with one subscriber and these payable lines, each a renewal earned at half. */
const creatorWith = async (name: string, country: string, cents: number[], email = true) => {
  const { db } = connection;
  const made = await creators.create(db, {
    projectId,
    name,
    email: email ? `${name.toLowerCase()}@example.com` : null,
    country,
    emailSourceUrl: null,
    foundBy: null,
    channels: [{ platform: "tiktok", handle: name, url: `https://tiktok.com/@${name}` }],
  });
  const subscriber = `${made.id}-sub`;
  await money.attribute(db, projectId, [
    {
      subscriber,
      creatorId: made.id,
      source: "campaign",
      eventId: `${made.id}-0`,
      attributedAt: new Date(NOW.getTime() - 200 * DAY_MS),
    },
  ]);
  const attribution = (await money.attributions(db, projectId)).find(
    (row) => row.subscriber === subscriber,
  );
  await money.earn(
    db,
    cents.map((amountCents, i) => ({
      attributionId: attribution?.id ?? "",
      eventId: `${made.id}-${i + 1}`,
      type: amountCents < 0 ? ("refunded" as const) : ("renewed" as const),
      proceedsCents: Math.abs(amountCents) * 2,
      shareBps: 5000,
      amountCents,
      occurredAt: new Date(NOW.getTime() - 60 * DAY_MS),
      payableAt: new Date(NOW.getTime() - 15 * DAY_MS),
    })),
  );
  return made;
};

/** A batch as the worker proposes it, its check of the given verdict. */
const batchOf = async (
  who: { id: string; name: string }[],
  verdict: StoreCheckVerdict,
): Promise<PayoutBatchPayload> => {
  const lines = await money.unpaid(connection.db, projectId);
  return {
    period: "2026-10",
    asOf: NOW.toISOString(),
    payouts: who.map((creator) => {
      const own = lines.filter((line) => line.creatorId === creator.id);
      return {
        creatorId: creator.id,
        creatorName: creator.name,
        amountCents: own.reduce((sum, line) => sum + line.amountCents, 0),
        paymentMethod: "ach" as const,
        lineIds: own.map((line) => line.id),
      };
    }),
    carried: [],
    check: {
      verdict,
      paidCents: 100_000,
      owedCents: verdict === "over" ? 130_000 : 101_000,
      deposits: 3,
      driftBps: verdict === "over" ? 3000 : 99,
      thresholdBps: 1000,
      paidWindow: { from: NOW.toISOString(), until: NOW.toISOString() },
      owedWindow: { from: NOW.toISOString(), until: NOW.toISOString() },
    },
  };
};

const proposeBatch = (payload: PayoutBatchPayload) =>
  proposals.create(connection.db, {
    projectId,
    kind: PAYOUT_BATCH,
    payload,
    summary: payoutBatchProposal.summary(payload, { currency: "USD" }),
    proposedBy: null,
    expiresAt: new Date(NOW.getTime() + 14 * DAY_MS),
  });

describe("the payout_batch proposal, on the console", () => {
  it("is refused while a batch of the project already waits", async () => {
    const maya = await creatorWith("Maya", "us", [1700, 1700]);
    const first = await proposeBatch(await batchOf([maya], "within"));
    expect(await payoutBatchProposal.admit({ db: connection.db }, projectId, first.payload)).toBe(
      "a batch of this project already waits on the owner",
    );
    // Approved, it makes Maya's payout and statement, and asks for it to be sent.
    asked.length = 0;
    const approved = await request<{ proposal: { status: string; ref: string } }>(
      "POST",
      `/api/proposals/${first.id}/approve`,
      {},
    );
    expect(approved.body.proposal).toMatchObject({ status: "approved", ref: "2026-10" });
    expect(asked).toEqual([`payouts ${projectId}`]);
    const [payout] = await payouts.ofCreators(connection.db, [maya.id]);
    expect(payout).toMatchObject({ amountCents: 3400, status: "approved", proposalId: first.id });
    expect(await payoutBatchProposal.admit({ db: connection.db }, projectId, first.payload)).toBe(
      null,
    );
  });

  it("over the check's threshold, needs the owner's note: refused without it, still waiting", async () => {
    const luna = await creatorWith("Luna", "us", [5000]);
    const batch = await proposeBatch(await batchOf([luna], "over"));
    expect(storeCheckVerdicts.over.needsNote).toBe(true);
    const bare = await request<{ error: string; reason: string }>(
      "POST",
      `/api/proposals/${batch.id}/approve`,
      { note: "  " },
    );
    expect(bare).toEqual({
      status: 400,
      body: {
        error: "invalid",
        reason:
          "the check is over its threshold: approving this batch needs a note saying why it is right",
      },
    });
    expect((await proposals.get(connection.db, batch.id))?.status).toBe("waiting");
    expect(await payouts.ofCreators(connection.db, [luna.id])).toEqual([]);
    const noted = await request<{ proposal: { status: string; note: string } }>(
      "POST",
      `/api/proposals/${batch.id}/approve`,
      { note: "Apple paid September late" },
    );
    expect(noted.body.proposal).toMatchObject({
      status: "approved",
      note: "Apple paid September late",
    });
    expect((await payouts.ofCreators(connection.db, [luna.id]))[0]?.status).toBe("approved");
  });
});

describe("a creator's payee", () => {
  it("is invited to Mercury by the owner: asked, the worker told, and not twice while it is open", async () => {
    const ava = await creatorWith("Ava", "au", []);
    asked.length = 0;
    const invited = await request("POST", `/api/projects/tidewise/creators/${ava.id}/invite`);
    expect(invited).toEqual({ status: 200, body: { invited: true } });
    expect(asked).toEqual([`payees ${projectId}`]);
    const page = await request<{
      payouts: { payee: { inviteStatus: string; paymentMethod: string; taxForm: string } };
    }>("GET", `/api/projects/tidewise/creators/${ava.id}`);
    expect(page.body.payouts.payee).toMatchObject({
      inviteStatus: "asked",
      paymentMethod: "internationalWire",
      taxForm: "w8ben",
    });
    const again = await request("POST", `/api/projects/tidewise/creators/${ava.id}/invite`);
    expect(again).toEqual({
      status: 409,
      body: {
        error: "refused",
        reason: "Ava's invite is open already; Mercury hasn't answered it",
      },
    });
  });

  it("can't be invited without an email", async () => {
    const kit = await creatorWith("Kit", "us", [], false);
    expect(await request("POST", `/api/projects/tidewise/creators/${kit.id}/invite`)).toEqual({
      status: 409,
      body: { error: "refused", reason: "Kit has no email to invite" },
    });
  });
});

describe("End deal", () => {
  it("ends the creator and their deal, sets their code ending, and asks for the sweep", async () => {
    const { db } = connection;
    const nova = await creatorWith("Nova", "us", []);
    const codeId = await db.transaction(async (tx) => {
      const deal = await creators.recordDeal(tx, {
        creatorId: nova.id,
        proposalId: null,
        shareBps: 5000,
        windowMonths: 12,
        freePeriod: "ONE_MONTH",
        feeCents: null,
      });
      await creators.chooseWord(tx, nova.id, "NOVA");
      await creators.move(tx, nova.id, "candidate", "active");
      return (await codes.queue(tx, { dealId: deal.id, projectId })).id;
    });
    await codes.advance(db, codeId, ["waiting"], { status: "active" });
    asked.length = 0;
    const ended = await request<{ creator: { stage: string } }>(
      "POST",
      `/api/projects/tidewise/creators/${nova.id}/end`,
    );
    expect(ended.body.creator.stage).toBe("ended");
    expect((await creators.deals(db, [nova.id]))[0]?.status).toBe("ended");
    expect((await codes.ofProject(db, projectId, codeId))?.status).toBe("deactivating");
    expect(asked).toEqual([`sweep ${projectId}`]);
    expect(await request("POST", `/api/projects/tidewise/creators/${nova.id}/end`)).toEqual({
      status: 409,
      body: { error: "refused", reason: "Nova has no deal running" },
    });
  });
});

describe("the Payouts page", () => {
  it("shows each batch with its payouts and the check's last numbers", async () => {
    const page = await request<Awaited<ReturnType<typeof payoutsPage>>>(
      "GET",
      "/api/projects/tidewise/payouts",
    );
    expect(page.body.batches.map((b) => [b.period, b.status, b.payouts.length])).toEqual([
      ["2026-10", "approved", 1],
      ["2026-10", "approved", 1],
    ]);
    expect(page.body.check).toMatchObject({ verdict: "over", driftBps: 3000 });
  });

  it("totals each creator's year by what was sent, and lists the 1099s at the threshold in January", async () => {
    const { db } = connection;
    const rows = await payouts.inStatus(db, projectId, ["approved"]);
    const sentAt = new Date("2026-06-15T15:00:00Z");
    for (const row of rows) {
      await payouts.advance(db, row.id, ["approved"], { status: "sent", sentAt });
    }
    const january = new Date("2027-01-10T15:00:00Z");
    const project = {
      id: projectId,
      context: { countries: ["us" as const], competitors: [], terms: [] },
    };
    await creators.updateProgram(db, projectId, ["us"], { taxThresholdCents: 5000 });
    const page = await payoutsPage(db, project, TEST_ZONE, january);
    expect(page.yearEnd).toMatchObject({
      year: 2026,
      creators: [{ name: "Luna", totalCents: 5000 }],
    });
    const june = await payoutsPage(db, project, TEST_ZONE, new Date("2026-07-01T15:00:00Z"));
    expect(june.yearEnd).toBeNull();
    expect(june.year.creators.map((c) => [c.name, c.totalCents])).toEqual([
      ["Luna", 5000],
      ["Maya", 3400],
    ]);
  });
});
