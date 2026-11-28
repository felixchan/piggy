import {
  type Agent,
  agents,
  type Connection,
  codes,
  connect,
  creators,
  emails,
  posts,
  projects,
  proposals,
  schema,
  tasks,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { callDoorTool } from "./door/call.ts";
import type { Services } from "./services.ts";
import { quietQueue, testServices } from "./testing.ts";

let connection: Connection;
let services: Services;
let app: ReturnType<typeof createApp>;
let assistant: Agent;
let tidewiseId: string;
/** What approving asked the worker for, in order. */
const asked: string[] = [];

const request = async <T>(method: string, path: string, body?: unknown) => {
  const response = await app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as T };
};

let calls = 0;
/** A door tool called as Assistant, each write under a fresh idempotency key. */
const door = async (name: string, args: Record<string, unknown>) => {
  calls += 1;
  return callDoorTool(services, assistant, name, { ...args, idempotencyKey: `k-${calls}` });
};
const doorOk = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
  const result = await door(name, args);
  if (!result.ok) throw new Error(`${name} refused: ${result.reason}`);
  return result.output as T;
};

/** A creator added through the door and moved to agreed, as outreach would leave them. */
const agreed = async (name: string, handle: string) => {
  const { creator } = await doorOk<{ creator: { id: string } }>("creators.add", {
    project: "tidewise",
    name,
    country: "au",
    email: `${handle}@example.com`,
    emailSourceUrl: `https://linktr.ee/${handle}`,
    channels: [
      {
        platform: "tiktok",
        handle: `@${handle}`,
        url: `https://tiktok.com/@${handle}`,
        measured: { followers: 41_000, engagement: 0.062, audienceCountries: ["au", "nz"] },
      },
    ],
  });
  for (const stage of ["contacted", "replied", "agreed"]) {
    await doorOk("creators.move", { project: "tidewise", id: creator.id, stage });
  }
  return creator.id;
};

beforeAll(async () => {
  connection = connect(await freshDatabase("api_creators"));
  services = testServices(connection.db, {
    queue: {
      ...quietQueue,
      sendCodes: async (projectId) => {
        asked.push(`codes ${projectId}`);
      },
      sendSettle: async (projectId) => {
        asked.push(`settle ${projectId}`);
      },
    },
  });
  app = createApp(services);
  tidewiseId = (
    await projects.create(connection.db, {
      slug: "tidewise",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us", "au", "nz"], competitors: [], terms: [] },
    })
  ).id;
  assistant = await agents.create(connection.db, {
    name: "assistant",
    title: "Assistant",
    scopes: ["read", "creators", "propose"],
    caps: {},
    projects: [],
    keyHash: "a".repeat(64),
    keyPrefix: "pig_test",
  });
});
afterAll(() => connection?.close());

describe("creators through the door", () => {
  it("names a creator the owner found by the owner's user row, never a name in the code", async () => {
    const { id } = await creators.create(connection.db, {
      projectId: tidewiseId,
      foundBy: null,
      name: "Noor",
      email: null,
      country: "au",
      emailSourceUrl: null,
      channels: [],
    });
    const found = async () =>
      (
        await request<{ creator: { foundByName: string } }>(
          "GET",
          `/api/projects/tidewise/creators/${id}`,
        )
      ).body.creator.foundByName;
    expect(await found()).toBe("the owner");
    await connection.db
      .insert(schema.user)
      .values({ id: "owner-1", name: "Sam Lee", email: "owner@example.com" });
    expect(await found()).toBe("Sam Lee");
    await connection.db.delete(schema.user);
  });

  it("adds a candidate with their channels, and refuses one already here by a handle", async () => {
    const id = await agreed("Maya", "maya.sun");
    const page = await request<{ creator: { stage: string; foundByName: string } }>(
      "GET",
      `/api/projects/tidewise/creators/${id}`,
    );
    expect(page.body.creator).toMatchObject({ stage: "agreed", foundByName: "Assistant" });
    const again = await door("creators.add", {
      project: "tidewise",
      name: "Maya again",
      country: "au",
      channels: [{ platform: "tiktok", handle: "MAYA.SUN", url: "https://tiktok.com/@maya.sun" }],
    });
    expect(again).toEqual({ ok: false, reason: `already a creator here: Maya (${id})` });
  });

  it("refuses a move the table doesn't allow, and any move into active", async () => {
    const { creator } = await doorOk<{ creator: { id: string } }>("creators.add", {
      project: "tidewise",
      name: "Nova",
      country: "us",
      channels: [{ platform: "youtube", handle: "nova", url: "https://youtube.com/@nova" }],
    });
    expect(
      await door("creators.move", { project: "tidewise", id: creator.id, stage: "agreed" }),
    ).toEqual({
      ok: false,
      reason:
        "a creator in Candidate can't move to Agreed; from Candidate: Contacted, Not a fit, Declined, Opted out",
    });
    expect(
      await door("creators.move", { project: "tidewise", id: creator.id, stage: "active" }),
    ).toEqual({
      ok: false,
      reason: "only an approved deal moves a creator to Active",
    });
  });
});

describe("a deal", () => {
  const menu =
    "the menu: share 5000 bps, window 12 months, free period ONE_MONTH, fee none or one of 5000, 10000, 20000 cents";

  it("off the menu is refused at the door, and never becomes a proposal", async () => {
    const id = await agreed("Luna", "luna.uv");
    const before = (await proposals.list(connection.db)).length;
    expect(
      await door("deals.propose", { project: "tidewise", creatorId: id, feeCents: 7500 }),
    ).toEqual({
      ok: false,
      reason: `not on the program's menu: fee 7500 cents; ${menu}`,
    });
    expect(
      await door("deals.propose", { project: "tidewise", creatorId: id, shareBps: 7000 }),
    ).toEqual({
      ok: false,
      reason: `not on the program's menu: share 7000 bps; ${menu}`,
    });
    expect((await proposals.list(connection.db)).length).toBe(before);
  });

  it("is approved in one transaction: the deal, the creator active, the code waiting for their word", async () => {
    const id = await agreed("Sol Rivera", "sol.r");
    const { proposal } = await doorOk<{ proposal: { id: string; summary: string } }>(
      "deals.propose",
      { project: "tidewise", creatorId: id, feeCents: 10000 },
    );
    expect(proposal.summary).toBe("Sol Rivera: 50% for 12 months, free 1 month, fee $100.00");
    asked.length = 0;
    const approved = await request<{ proposal: { status: string; ref: string } }>(
      "POST",
      `/api/proposals/${proposal.id}/approve`,
      { note: "" },
    );
    expect(approved.body.proposal.status).toBe("approved");
    const creator = await creators.get(connection.db, tidewiseId, id);
    // The creator chooses their word on the portal: the deal gives none.
    expect(creator).toMatchObject({ stage: "active", word: null });
    const [deal] = await creators.deals(connection.db, [id]);
    expect(deal).toMatchObject({
      id: approved.body.proposal.ref,
      shareBps: 5000,
      windowMonths: 12,
      freePeriod: "ONE_MONTH",
      feeCents: 10000,
      status: "approved",
      proposalId: proposal.id,
    });
    const [code] = await codes.ofDeals(connection.db, [deal?.id ?? ""]);
    expect(code).toMatchObject({ status: "waiting", appleCodeId: null, projectId: tidewiseId });
    // Once committed, the worker is asked to make the code and settle; nothing called Apple.
    expect(asked).toEqual([`codes ${tidewiseId}`, `settle ${tidewiseId}`]);
  });

  it("takes the owner's changes on approval, and keeps them on the proposal", async () => {
    const id = await agreed("Ari", "ari.sun");
    const { proposal } = await doorOk<{ proposal: { id: string } }>("deals.propose", {
      project: "tidewise",
      creatorId: id,
    });
    const refused = await request("POST", `/api/proposals/${proposal.id}/approve`, {
      changes: { freePeriod: "SIX_MONTHS" },
    });
    expect(refused.status).toBe(400);
    const approved = await request<{ proposal: { status: string } }>(
      "POST",
      `/api/proposals/${proposal.id}/approve`,
      { changes: { shareBps: 6000, windowMonths: 18 } },
    );
    expect(approved.body.proposal.status).toBe("approved");
    const [deal] = await creators.deals(connection.db, [id]);
    expect(deal).toMatchObject({ shareBps: 6000, windowMonths: 18, feeCents: null });
    expect((await proposals.get(connection.db, proposal.id))?.changes).toEqual({
      shareBps: 6000,
      windowMonths: 18,
    });
  });

  it("writes nothing when applying fails: the creator moved meanwhile fails the proposal", async () => {
    const id = await agreed("Kai", "kai.uv");
    const { proposal } = await doorOk<{ proposal: { id: string } }>("deals.propose", {
      project: "tidewise",
      creatorId: id,
    });
    // Kai declines before the owner approves.
    await creators.move(connection.db, id, "agreed", "declined");
    const failed = await request<{ proposal: { status: string; error: string } }>(
      "POST",
      `/api/proposals/${proposal.id}/approve`,
      {},
    );
    expect(failed.body.proposal).toMatchObject({
      status: "failed",
      error: "Error: Kai is declined, no longer agreed",
    });
    expect(await creators.deals(connection.db, [id])).toEqual([]);
    expect(await codes.ofDeals(connection.db, [])).toEqual([]);
  });
});

describe("posts", () => {
  it("are recorded with their Change; a failed check opens a hold, a passing one closes it", async () => {
    const id = await agreed("Rae", "rae.sun");
    const { post } = await doorOk<{ post: { id: string } }>("posts.add", {
      project: "tidewise",
      creatorId: id,
      url: "https://tiktok.com/@rae.sun/video/1",
      platform: "tiktok",
      postedOn: "2026-10-28",
    });
    const changes = await request<{ changes: { kind: string; ref: string; title: string }[] }>(
      "GET",
      "/api/projects/tidewise/changes",
    );
    expect(changes.body.changes.find((c) => c.ref === post.id)).toMatchObject({
      kind: "post",
      title: "Rae's post",
    });
    const failed = await doorOk<{ hold: { reason: string; closedAt: string | null } }>(
      "posts.check",
      { project: "tidewise", postId: post.id, disclosed: false, claimsOk: true, note: "no #ad" },
    );
    expect(failed.hold).toMatchObject({ reason: "post_undisclosed", closedAt: null });
    // A second failing check keeps the one hold.
    await doorOk("posts.check", {
      project: "tidewise",
      postId: post.id,
      disclosed: false,
      claimsOk: true,
    });
    expect(await posts.holds(connection.db, [id])).toHaveLength(1);
    const passed = await doorOk<{ hold: null }>("posts.check", {
      project: "tidewise",
      postId: post.id,
      disclosed: true,
      claimsOk: true,
      evidenceUrl: "https://example.com/screenshot.png",
    });
    expect(passed.hold).toBeNull();
    expect(await posts.holds(connection.db, [id])).toEqual([]);
    expect(await posts.holds(connection.db, [id], { open: false })).toHaveLength(1);
  });
});

describe("the console's Creators", () => {
  it("lists the pipeline by stage, with each creator's channels and counts", async () => {
    const listed = await request<{
      creators: {
        name: string;
        stage: string;
        channels: unknown[];
        counts: { redemptions: number };
      }[];
    }>("GET", "/api/projects/tidewise/creators?stage=active");
    expect(listed.body.creators.map((c) => c.name)).toEqual(["Sol Rivera", "Ari"]);
    expect(listed.body.creators[0]?.channels).toHaveLength(1);
    expect(listed.body.creators[0]?.counts.redemptions).toBe(0);
  });

  it("reads and saves the program, made with the defaults, and shows its offer waiting and why", async () => {
    const read = await request<{
      program: { shareBps: number; territories: string[] };
      offer: unknown;
    }>("GET", "/api/projects/tidewise/creators/program");
    expect(read.body.program).toMatchObject({ shareBps: 5000, territories: ["us", "au", "nz"] });
    expect(read.body.offer).toEqual({
      status: "waiting",
      waits: "the creator program is off",
      referenceName: "partners",
      freePeriod: "ONE_MONTH",
      plan: null,
      error: null,
      termsChanged: false,
    });
    const saved = await request<{ program: { holdDays: number } }>(
      "PATCH",
      "/api/projects/tidewise/creators/program",
      { holdDays: 30 },
    );
    expect(saved.body.program.holdDays).toBe(30);
    // A free period past 90 days is refused.
    expect(
      (
        await request("PATCH", "/api/projects/tidewise/creators/program", {
          freePeriod: "SIX_MONTHS",
        })
      ).status,
    ).toBe(400);
    await request("PATCH", "/api/projects/tidewise/creators/program", { holdDays: 45 });
    const plans = await request<{ reason: string }>(
      "GET",
      "/api/projects/tidewise/creators/program/plans",
    );
    expect(plans.body).toEqual({ reason: "Connect App Store Connect to pick a plan." });
  });

  it("shows a creator's code waiting and why, and retries a failed code or offer, and nothing else", async () => {
    const [sol] = (await creators.list(connection.db, tidewiseId, { stages: ["active"] })) ?? [];
    const page = await request<{ code: { status: string; waits: string; word: string | null } }>(
      "GET",
      `/api/projects/tidewise/creators/${sol?.id}`,
    );
    expect(page.body.code).toMatchObject({
      status: "waiting",
      waits: "the deal isn't signed yet",
      word: null,
    });
    const [deal] = await creators.deals(connection.db, [sol?.id ?? ""]);
    const [code] = await codes.ofDeals(connection.db, [deal?.id ?? ""]);
    if (!code) throw new Error("no code");
    const path = `/api/projects/tidewise/creators/codes/${code.id}/retry`;
    expect((await request("POST", path)).status).toBe(409);
    await codes.advance(connection.db, code.id, ["waiting"], {
      status: "failed",
      error: "Apple said no",
    });
    asked.length = 0;
    expect(await request("POST", path)).toEqual({ status: 200, body: { retried: true } });
    expect(asked).toEqual([`codes ${tidewiseId}`]);
    expect((await codes.ofDeals(connection.db, [code.dealId]))[0]).toMatchObject({
      status: "waiting",
      error: null,
    });

    // The program's offer: nothing to retry until it failed.
    const offerPath = "/api/projects/tidewise/creators/program/offer/retry";
    expect((await request("POST", offerPath)).status).toBe(409);
    await codes.beginOffer(connection.db, {
      projectId: tidewiseId,
      product: "6740000001",
      freePeriod: "ONE_MONTH",
      referenceName: "partners",
    });
    await codes.advanceOffer(connection.db, tidewiseId, ["making"], {
      status: "failed",
      error: "Apple said no",
    });
    const failed = await request<{
      offer: { status: string; error: string; termsChanged: boolean };
    }>("GET", "/api/projects/tidewise/creators/program");
    // The program has no plan picked, unlike the offer: its terms have changed since.
    expect(failed.body.offer).toMatchObject({
      status: "failed",
      error: "Apple said no",
      termsChanged: true,
    });
    expect((await request("POST", offerPath)).status).toBe(200);
    expect(await codes.offerOf(connection.db, tidewiseId)).toMatchObject({
      status: "making",
      error: null,
    });
  });
});

describe("the program's money", () => {
  it("names the currency and Mercury, and refuses to turn a program on in a currency without cents", async () => {
    const usd = await request<{ currency: string; provider: { title: string }; refusal: null }>(
      "GET",
      "/api/projects/tidewise/creators/program",
    );
    expect(usd.body).toMatchObject({
      currency: "USD",
      provider: { title: "Mercury" },
      refusal: null,
    });
    await projects.create(connection.db, {
      slug: "tidewise-jp",
      name: "Tidewise JP",
      hue: "sky",
      context: { countries: ["jp"], competitors: [], terms: [], currency: "JPY" },
    });
    const jpy = await request<{ refusal: string }>(
      "GET",
      "/api/projects/tidewise-jp/creators/program",
    );
    expect(jpy.body.refusal).toBe(
      "The creator program keeps its money in hundredths, and JPY has 0 digits after the point: a project in JPY can't run one.",
    );
    expect(
      await request("PATCH", "/api/projects/tidewise-jp/creators/program", { enabled: true }),
    ).toEqual({ status: 409, body: { error: "refused", reason: jpy.body.refusal } });
    expect(
      (
        await request("PATCH", "/api/projects/tidewise-jp/creators/program", {
          payoutProvider: "stripe",
        })
      ).body,
    ).toEqual({ error: "refused", reason: 'Piggy knows no payout provider "stripe"' });
  });

  it("says a provider that doesn't pay in the project's currency refuses its payouts", async () => {
    await projects.create(connection.db, {
      slug: "tidewise-eu",
      name: "Tidewise EU",
      hue: "teal",
      context: { countries: ["de"], competitors: [], terms: [], currency: "EUR" },
    });
    const eur = await request<{ currency: string; refusal: string }>(
      "GET",
      "/api/projects/tidewise-eu/creators/program",
    );
    expect(eur.body).toEqual(
      expect.objectContaining({
        currency: "EUR",
        refusal:
          "Mercury pays in USD, and this project's currency is EUR: Piggy doesn't convert between them.",
      }),
    );
  });
});

describe("the invitation", () => {
  it("makes the invitation: the invite rule's task, once, with the signed link to the creators' host", async () => {
    await creators.updateProgram(connection.db, tidewiseId, ["us", "au", "nz"], {
      creatorsHost: "creators.example.com",
    });
    const id = await agreed("Tia Moss", "tia.m");
    const { proposal } = await doorOk<{ proposal: { id: string } }>("deals.propose", {
      project: "tidewise",
      creatorId: id,
    });
    await request("POST", `/api/proposals/${proposal.id}/approve`, { note: "" });
    const [deal] = await creators.deals(connection.db, [id]);
    const made = (await tasks.list(connection.db)).filter((task) => task.kind === "invite");
    const mine = made.filter((task) => (task.payload as { creator: string }).creator === id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      title: "Send Tia Moss their invitation",
      ruleKey: `invite:${deal?.id}`,
      payload: { creator: id, deal: deal?.id },
    });
    const page = await request<{ invitation: { url: string; signed: null; emailed: null } }>(
      "GET",
      `/api/projects/tidewise/creators/${id}`,
    );
    expect(page.body.invitation.url).toMatch(/^https:\/\/creators\.example\.com\/i\/[\w-]+$/);
    expect(mine[0]?.body).toContain(page.body.invitation.url);
    expect(page.body.invitation).toMatchObject({ signed: null, emailed: null });
    // The token names the deal, signed for this project only.
    const token = page.body.invitation.url.split("/i/")[1] ?? "";
    const read = services.references.read(token);
    expect(read?.id).toBe(deal?.id);
    expect(read?.signedFor(`${tidewiseId}/invitation`)).toBe(true);
    expect(read?.signedFor("another/invitation")).toBe(false);

    // The owner sends it by email: queued once in Tidewise's name; a second ask is refused.
    const sent = await request<{ queued: true }>(
      "POST",
      `/api/projects/tidewise/creators/${id}/invitation`,
    );
    expect(sent).toEqual({ status: 200, body: { queued: true } });
    const again = await request<{ reason: string }>(
      "POST",
      `/api/projects/tidewise/creators/${id}/invitation`,
    );
    expect(again).toEqual({
      status: 409,
      body: { error: "refused", reason: "Tia Moss's invitation was emailed already" },
    });
    const [mail] = await emails.ofCreator(connection.db, id);
    expect(mail).toMatchObject({ kind: "invitation", to: "tia.m@example.com", status: "queued" });
    expect(mail?.textBody).toContain(`Open your page: ${page.body.invitation.url}`);
    expect(mail?.textBody).not.toContain("Piggy");
  });
});
