import {
  AppleRefused,
  type NewCustomCode,
  type NewOffer,
} from "@piggy/connector-app-store-connect";
import type { LedgerRow } from "@piggy/core";
import { holdReasons } from "@piggy/creators";
import {
  type Connection,
  codes,
  connect,
  connections,
  creators,
  imports,
  money,
  portal,
  posts,
  projects,
  tasks,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { writeImport } from "@piggy/imports";
import { sampleDeclared, sampleProject } from "@piggy/ledger-sample";
import { writeSample } from "@piggy/ledger-sample/write";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type CreatorApple, makeCodes, sweepCodes } from "./creators/codes.ts";
import { runRules } from "./creators/rules.ts";
import { settleProject } from "./creators/settle.ts";

const PLAN = "6740000002";
const NOW = new Date("2026-10-30T15:00:00Z");

/** The calls that make something at Apple. */
type Step = "offer" | "customCode";

/**
 * Apple, faked in memory: the plan's offers and each one's custom codes. It
 * keeps what it was asked to make, counts every call that makes something,
 * can refuse one, and can fail just after one is made (the reply lost), as
 * a dropped connection would. It can switch off a custom code, and nothing
 * else: Piggy never switches an offer off.
 */
const fakeApple = () => {
  const made: Record<Step, number> = { offer: 0, customCode: 0 };
  const plan: { id: string; name: string; active: boolean }[] = [];
  const customs = new Map<string, { id: string; customCode: string; active: boolean }[]>();
  const offersAsked: NewOffer[] = [];
  const codesAsked: NewCustomCode[] = [];
  const deactivated: string[] = [];
  let lostAfter: Step | null = null;
  let refuse: Step | null = null;
  const step = (name: Step) => {
    if (refuse === name) {
      refuse = null;
      throw new AppleRefused(
        409,
        "ENTITY_ERROR",
        "The request entity is invalid.",
        `No ${name} for you.`,
      );
    }
    made[name] += 1;
  };
  const lose = (name: Step) => {
    if (lostAfter === name) {
      lostAfter = null;
      throw new Error(`the connection dropped after the ${name} was made`);
    }
  };
  const apple: CreatorApple = {
    offers: async () => plan.map((o) => ({ ...o, duration: "ONE_MONTH", offerMode: "FREE_TRIAL" })),
    createOffer: async (offer) => {
      step("offer");
      offersAsked.push(offer);
      const row = { id: `oc-${plan.length + 1}`, name: offer.name, active: true };
      plan.push(row);
      lose("offer");
      return { ...row, duration: offer.duration, offerMode: offer.offerMode };
    },
    customCodes: async (offerId) =>
      (customs.get(offerId) ?? []).map((c) => ({
        ...c,
        numberOfCodes: 25_000,
        expirationDate: null,
      })),
    createCustomCode: async (code) => {
      step("customCode");
      codesAsked.push(code);
      const all = customs.get(code.offerId) ?? [];
      const row = { id: `occ-${all.length + 1}`, customCode: code.customCode, active: true };
      customs.set(code.offerId, [...all, row]);
      lose("customCode");
      return { ...row, numberOfCodes: code.numberOfCodes, expirationDate: null };
    },
    deactivateCustomCode: async (id) => {
      deactivated.push(id);
      for (const row of [...customs.values()].flat()) if (row.id === id) row.active = false;
    },
  };
  return {
    apple,
    made,
    plan,
    offersAsked,
    codesAsked,
    deactivated,
    loseAfter: (name: Step) => {
      lostAfter = name;
    },
    refuseAt: (name: Step) => {
      refuse = name;
    },
  };
};

let connection: Connection;
let url: string;

beforeAll(async () => {
  url = await freshDatabase("worker_creators");
  connection = connect(url);
});
afterAll(() => connection?.close());

/** A project with the program on, a plan picked, and App Store Connect checked ok. */
const projectReady = async (slug: string) => {
  const { db } = connection;
  const project = await projects.create(db, {
    slug,
    name: slug,
    hue: "amber",
    context: { countries: ["us", "au", "nz"], competitors: [], terms: [] },
  });
  await creators.updateProgram(db, project.id, project.context.countries, {
    enabled: true,
    appleSubscriptionId: PLAN,
  });
  await connections.save(db, {
    projectId: project.id,
    kind: "app-store-connect",
    settings: { issuerId: "57246542-96fe-1a63-e053-0824d011072a", keyId: "2X9R4HXF34" },
    secret: { ciphertext: "sealed", version: 1 },
  });
  await connections.record(db, project.id, "app-store-connect", { status: "ok", error: null });
  return project;
};

/**
 * An active creator with an approved deal and its code waiting, as a
 * deal's approval leaves them; signed by the creator and their word chosen
 * unless said, as the portal leaves them.
 */
const dealWith = async (
  projectId: string,
  name: string,
  word: string | null,
  approvedAt = NOW,
  signed = true,
): Promise<{ creatorId: string; codeId: string; dealId: string }> => {
  const { db } = connection;
  const creator = await creators.create(db, {
    projectId,
    name,
    email: null,
    country: "us",
    emailSourceUrl: null,
    foundBy: null,
    channels: [
      { platform: "tiktok", handle: name.toLowerCase(), url: `https://tiktok.com/@${name}` },
    ],
  });
  return db.transaction(async (tx) => {
    const deal = await creators.recordDeal(tx, {
      creatorId: creator.id,
      proposalId: null,
      shareBps: 5000,
      windowMonths: 12,
      freePeriod: "ONE_MONTH",
      feeCents: null,
      approvedAt,
    });
    if (word !== null) await creators.chooseWord(tx, creator.id, word);
    await creators.move(tx, creator.id, "candidate", "active");
    const code = await codes.queue(tx, { dealId: deal.id, projectId });
    if (signed) {
      await portal.accept(tx, {
        dealId: deal.id,
        creatorId: creator.id,
        version: "v0",
        textHash: "0".repeat(64),
        typedName: name,
        at: approvedAt,
      });
    }
    return { creatorId: creator.id, codeId: code.id, dealId: deal.id };
  });
};

const log = () => {};
const codeOf = async (projectId: string, id: string) =>
  codes.ofProject(connection.db, projectId, id);
const makeWith = (fake: ReturnType<typeof fakeApple>) =>
  makeCodes({ db: connection.db, appleFor: async () => fake.apple, log });

describe("codes.make, against a fake Apple", () => {
  it("makes the program's one offer, then a signed creator's code inside it, and the deal active", async () => {
    const project = await projectReady("make-one");
    const { codeId, creatorId } = await dealWith(project.id, "Maya", "MAYA");
    const fake = fakeApple();
    await makeWith(fake)({ projectId: project.id });
    expect(await codes.offerOf(connection.db, project.id)).toMatchObject({
      status: "active",
      product: PLAN,
      freePeriod: "ONE_MONTH",
      referenceName: "partners",
      appleOfferId: "oc-1",
      error: null,
    });
    // The offer: free for the program's period, for new customers, in its territories.
    expect(fake.offersAsked).toEqual([
      {
        subscriptionId: PLAN,
        name: "partners",
        customerEligibilities: ["NEW"],
        offerEligibility: "REPLACE_INTRO_OFFERS",
        duration: "ONE_MONTH",
        numberOfPeriods: 1,
        offerMode: "FREE_TRIAL",
        territories: ["USA", "AUS", "NZL"],
      },
    ]);
    // The code: her word, upper case, no expiry, no cap below Apple's own.
    expect(fake.codesAsked).toEqual([
      { offerId: "oc-1", customCode: "MAYA", numberOfCodes: 25_000 },
    ]);
    expect(await codeOf(project.id, codeId)).toMatchObject({
      status: "active",
      appleCodeId: "occ-1",
      error: null,
    });
    expect((await creators.deals(connection.db, [creatorId]))[0]?.status).toBe("active");
  });

  it("makes every creator's code in the one offer: twelve at once", async () => {
    const project = await projectReady("make-many");
    const made = [];
    for (let n = 1; n <= 12; n += 1) made.push(await dealWith(project.id, `C${n}`, `CODE${n}`));
    const fake = fakeApple();
    await makeWith(fake)({ projectId: project.id });
    expect(fake.made).toEqual({ offer: 1, customCode: 12 });
    expect(fake.plan).toHaveLength(1);
    for (const { codeId } of made) {
      expect((await codeOf(project.id, codeId))?.status).toBe("active");
    }
  });

  it("passes over a code whose deal isn't signed, says why, and makes it once signed", async () => {
    const project = await projectReady("make-unsigned");
    const unsigned = await dealWith(project.id, "Ina", "INA", NOW, false);
    const signed = await dealWith(project.id, "Jo", "JO");
    const fake = fakeApple();
    const waited: unknown[] = [];
    const make = makeCodes({
      db: connection.db,
      appleFor: async () => fake.apple,
      log: (message, data) => waited.push({ message, ...data }),
    });
    await make({ projectId: project.id });
    expect((await codeOf(project.id, unsigned.codeId))?.status).toBe("waiting");
    expect((await codeOf(project.id, signed.codeId))?.status).toBe("active");
    expect(waited).toContainEqual({
      message: "code waits",
      projectId: project.id,
      codeId: unsigned.codeId,
      reason: "the deal isn't signed yet",
    });
    await connection.db.transaction((tx) =>
      portal.accept(tx, {
        dealId: unsigned.dealId,
        creatorId: unsigned.creatorId,
        version: "v0",
        textHash: "0".repeat(64),
        typedName: "Ina",
        at: NOW,
      }),
    );
    await make({ projectId: project.id });
    expect((await codeOf(project.id, unsigned.codeId))?.status).toBe("active");
    expect(fake.made).toEqual({ offer: 1, customCode: 2 });
  });

  it("passes over a code whose creator hasn't chosen their word, and makes it once they have", async () => {
    const project = await projectReady("make-no-word");
    const { codeId, creatorId } = await dealWith(project.id, "Wren", null);
    const fake = fakeApple();
    const waited: unknown[] = [];
    const make = makeCodes({
      db: connection.db,
      appleFor: async () => fake.apple,
      log: (message, data) => waited.push({ message, ...data }),
    });
    await make({ projectId: project.id });
    expect((await codeOf(project.id, codeId))?.status).toBe("waiting");
    expect(waited).toContainEqual({
      message: "code waits",
      projectId: project.id,
      codeId,
      reason: "waiting for the creator to choose a code",
    });
    expect(fake.made.customCode).toBe(0);
    await creators.chooseWord(connection.db, creatorId, "WREN");
    await make({ projectId: project.id });
    expect((await codeOf(project.id, codeId))?.status).toBe("active");
    expect(fake.codesAsked.map((code) => code.customCode)).toEqual(["WREN"]);
  });

  it("makes nothing twice when a retry follows a failure just after the offer was made", async () => {
    const project = await projectReady("make-lost-offer");
    const { codeId } = await dealWith(project.id, "Cleo", "CLEO");
    const fake = fakeApple();
    fake.loseAfter("offer");
    const make = makeWith(fake);
    await make({ projectId: project.id });
    const failed = await codes.offerOf(connection.db, project.id);
    expect(failed).toMatchObject({ status: "failed" });
    expect(failed?.error).toContain("after the offer was made");
    // Her code waits for the offer meanwhile.
    expect((await codeOf(project.id, codeId))?.status).toBe("waiting");
    // The owner's Retry: making again, and made from what Apple already has.
    await codes.advanceOffer(connection.db, project.id, ["failed"], {
      status: "making",
      error: null,
    });
    await make({ projectId: project.id });
    expect((await codes.offerOf(connection.db, project.id))?.status).toBe("active");
    expect((await codeOf(project.id, codeId))?.status).toBe("active");
    expect(fake.made).toEqual({ offer: 1, customCode: 1 });
  });

  it("makes nothing twice when a retry follows a failure just after a code was made", async () => {
    const project = await projectReady("make-lost-code");
    const { codeId } = await dealWith(project.id, "Dara", "DARA");
    const fake = fakeApple();
    fake.loseAfter("customCode");
    const make = makeWith(fake);
    await make({ projectId: project.id });
    const failed = await codeOf(project.id, codeId);
    expect(failed).toMatchObject({ status: "failed" });
    expect(failed?.error).toContain("after the customCode was made");
    await codes.advance(connection.db, codeId, ["failed"], { status: "waiting", error: null });
    await make({ projectId: project.id });
    expect(await codeOf(project.id, codeId)).toMatchObject({
      status: "active",
      appleCodeId: "occ-1",
    });
    expect(fake.made).toEqual({ offer: 1, customCode: 1 });
  });

  it("leaves a refused code failed, with Apple's words", async () => {
    const project = await projectReady("make-refused");
    const { codeId } = await dealWith(project.id, "Dee", "DEE");
    const fake = fakeApple();
    fake.refuseAt("customCode");
    await makeWith(fake)({ projectId: project.id });
    expect(await codeOf(project.id, codeId)).toMatchObject({
      status: "failed",
      error:
        "AppleRefused: App Store Connect answered 409: The request entity is invalid. No customCode for you.",
    });
  });

  it("keeps the offer's own terms when the program's change: a new offer is the owner's to make", async () => {
    const project = await projectReady("make-terms");
    await dealWith(project.id, "Uma", "UMA");
    const fake = fakeApple();
    const make = makeWith(fake);
    await make({ projectId: project.id });
    await creators.updateProgram(connection.db, project.id, project.context.countries, {
      freePeriod: "TWO_WEEKS",
    });
    await dealWith(project.id, "Val", "VAL");
    await make({ projectId: project.id });
    expect(fake.made).toEqual({ offer: 1, customCode: 2 });
    expect((await codes.offerOf(connection.db, project.id))?.freePeriod).toBe("ONE_MONTH");
  });

  it("touches nothing at Apple while the program is off", async () => {
    const project = await projectReady("make-off");
    const { codeId } = await dealWith(project.id, "Eve", "EVE");
    await creators.updateProgram(connection.db, project.id, project.context.countries, {
      enabled: false,
    });
    let asked = false;
    await makeCodes({
      db: connection.db,
      appleFor: async () => {
        asked = true;
        return fakeApple().apple;
      },
      log,
    })({ projectId: project.id });
    expect(asked).toBe(false);
    expect(await codes.offerOf(connection.db, project.id)).toBeUndefined();
    expect((await codeOf(project.id, codeId))?.status).toBe("waiting");
  });
});

describe("codes.sweep", () => {
  it("switches off at Apple the code of a deal that ended, ends one never made, notes it, and never touches the offer", async () => {
    const project = await projectReady("sweep-deal-ended");
    const live = await dealWith(project.id, "Kit", "KIT");
    const fake = fakeApple();
    const deps = { db: connection.db, appleFor: async () => fake.apple, log };
    await makeCodes(deps)({ projectId: project.id });
    const waiting = await dealWith(project.id, "Lu", "LU", NOW, false);
    // Both creators' deals end: Kit's code is active at Apple, Lu's never made.
    for (const { creatorId } of [live, waiting]) {
      await creators.move(connection.db, creatorId, "active", "ended");
    }
    // The daily sweep, over every project, finds them.
    await sweepCodes(deps)({});
    expect((await codeOf(project.id, live.codeId))?.status).toBe("ended");
    expect((await codeOf(project.id, waiting.codeId))?.status).toBe("ended");
    expect(fake.deactivated).toEqual(["occ-1"]);
    expect(fake.plan).toEqual([{ id: "oc-1", name: "partners", active: true }]);
    expect((await codes.offerOf(connection.db, project.id))?.status).toBe("active");
    // Apple never takes a word twice: Kit's notes say a return is a new word, as a new deal.
    const [note] = await creators.notes(connection.db, live.creatorId);
    expect(note?.body).toBe(
      "The code KIT is switched off at Apple: the deal ended. Apple never lets a word be used again, so if Kit returns, they choose a new word with a new deal, such as KIT2.",
    );
    // Swept again, nothing more is asked of Apple, and nothing noted twice.
    await sweepCodes(deps)({ projectId: project.id });
    expect(fake.deactivated).toEqual(["occ-1"]);
    expect(await creators.notes(connection.db, live.creatorId)).toHaveLength(1);
  });

  it("leaves a running deal's code active: a code ends only with its deal", async () => {
    const project = await projectReady("sweep-running");
    const { codeId } = await dealWith(project.id, "Max", "MAX");
    const fake = fakeApple();
    const deps = { db: connection.db, appleFor: async () => fake.apple, log };
    await makeCodes(deps)({ projectId: project.id });
    await sweepCodes(deps)({ projectId: project.id });
    expect((await codeOf(project.id, codeId))?.status).toBe("active");
    expect(fake.deactivated).toEqual([]);
  });
});

let tidewise: string;
let maya: string;
let luna: string;

describe("creators.settle, on the sample with creators", () => {
  beforeAll(async () => {
    ({ projectId: tidewise } = await writeSample(url, { creators: true }));
    const long = new Date("2025-01-01T00:00:00Z");
    ({ creatorId: maya } = await dealWith(tidewise, "Maya", "MAYA", long));
    ({ creatorId: luna } = await dealWith(tidewise, "Luna", "LUNA", long));
    // A subscriber who paid twice, then typed Luna's word: only from then on earns.
    const monthsAgo = (months: number) => new Date(Date.UTC(2026, 9 - months, 1, 12));
    const rows: LedgerRow[] = [
      ["late-1", "purchased", monthsAgo(3), null],
      ["late-2", "renewed", monthsAgo(2), null],
      ["late-3", "renewed", monthsAgo(1), "luna"],
    ].map(([eventId, type, occurredAt, campaign]) => ({
      kind: "event",
      eventId: `txn:${eventId}`,
      subscriber: "anon-late",
      type: type as "purchased",
      product: "tidewise.monthly",
      period: "normal",
      price: 7.99,
      proceeds: 6.79,
      country: "us",
      store: "play_store",
      environment: "production",
      occurredAt: occurredAt as Date,
      expiresAt: null,
      offer: null,
      campaign: campaign as string | null,
    }));
    const queued = await imports.create(connection.db, {
      projectId: tidewise,
      source: "revenuecat",
      window: { from: "2026-07-01", until: "2026-10-29" },
      trigger: "manual",
    });
    expect((await writeImport(connection.db, queued, sampleDeclared.revenuecat, rows)).status).toBe(
      "succeeded",
    );
  });

  const linesOf = async (creatorId: string) => money.lines(connection.db, [creatorId]);

  it("attributes Maya's and Luna's subscribers once, and writes each line once, run twice", async () => {
    expect(sampleProject.slug).toBe("tidewise");
    const first = await settleProject(connection.db, tidewise, NOW);
    // Maya's 12 + 2 + 2 (a payment and its refund), Luna's 3, and the late subscriber's 1.
    expect(first).toMatchObject({ attributed: 6, lines: 20, held: 0 });
    const again = await settleProject(connection.db, tidewise, NOW);
    expect(again).toMatchObject({ attributed: 0, lines: 0, held: 0 });
    const kept = await money.attributions(connection.db, tidewise);
    const of = (id: string) => kept.filter((row) => row.creatorId === id);
    // Both by the word the app recorded: Maya's on iOS, Luna's on Android.
    expect(of(maya).map((row) => row.source)).toEqual(["campaign", "campaign", "campaign"]);
    expect(of(luna).map((row) => row.source)).toEqual(["campaign", "campaign", "campaign"]);
  });

  it("earns half of each payment's proceeds, and takes a refund back", async () => {
    const lines = await linesOf(maya);
    // 679 × 50% = 339.5, half to even: 340; the refund −340.
    expect(new Set(lines.map((line) => line.amountCents))).toEqual(new Set([340, -340]));
    expect(lines.filter((line) => line.type === "refunded")).toHaveLength(1);
  });

  it("earns nothing on the 14-month subscriber's renewals past the 12-month window", async () => {
    const lines = (await linesOf(maya)).filter((line) => line.eventId.includes("c-maya-1-"));
    expect(lines.map((line) => line.eventId.split("-").at(-1))).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
      "11",
      "12",
    ]);
  });

  it("earns nothing on a payment before the attribution", async () => {
    const late = (await linesOf(luna)).filter((line) => line.eventId.startsWith("txn:late"));
    expect(late.map((line) => line.eventId)).toEqual(["txn:late-3"]);
    const [attributed] = (await money.attributions(connection.db, tidewise)).filter(
      (row) => row.subscriber === "anon-late",
    );
    expect(attributed?.eventId).toBe("txn:late-3");
  });

  it("gives Luna's lapsed trial nothing", async () => {
    const lines = (await linesOf(luna)).filter((line) => line.eventId.includes("c-luna-2"));
    expect(lines).toEqual([]);
  });
});

describe("the check against Apple's per-code counts", () => {
  let project: string;
  let mine: string;

  /** An import of a project's, as its importer writes it. */
  const imported = async (
    source: "app-store-connect" | "revenuecat",
    window: { from: string; until: string },
    rows: LedgerRow[],
  ) => {
    const queued = await imports.create(connection.db, {
      projectId: project,
      source,
      window,
      trigger: "manual",
    });
    const written = await writeImport(connection.db, queued, sampleDeclared[source], rows);
    expect(written.status).toBe("succeeded");
  };

  /** Apple's Offer Redemption report's counts of MAYA, by Pacific day. */
  const appleCounts = (counts: Record<string, number>) =>
    imported(
      "app-store-connect",
      { from: "2026-07-01", until: "2026-10-29" },
      Object.entries(counts).map(([day, value]) => ({
        kind: "fact",
        metric: "store.code_redemptions",
        day,
        dims: { offerCode: "MAYA", country: "us" },
        value,
      })),
    );

  /** A subscriber who typed MAYA in the app and redeemed it at Apple: the free start carries the offer, a payment follows. */
  const redeemed = (subscriber: string, at: string): LedgerRow[] =>
    [
      {
        n: 0,
        type: "trial_started" as const,
        occurredAt: new Date(at),
        proceeds: 0,
        offer: "partners",
      },
      {
        n: 1,
        type: "renewed" as const,
        occurredAt: new Date(new Date(at).getTime() + 30 * 86_400_000),
        proceeds: 6.79,
        offer: null,
      },
    ].map(({ n, ...event }) => ({
      kind: "event",
      eventId: `txn:${subscriber}-${n}`,
      subscriber,
      product: "tidewise.monthly",
      period: "normal",
      price: event.proceeds === 0 ? 0 : 7.99,
      country: "us",
      store: "app_store",
      environment: "production",
      expiresAt: null,
      campaign: "maya",
      ...event,
    }));

  const appleHolds = async () =>
    (await posts.holds(connection.db, [mine])).filter((hold) => hold.reason === "apple_count");
  const logged: { message: string; reason?: unknown }[] = [];
  const settle = () =>
    settleProject(connection.db, project, NOW, (message, data) =>
      logged.push({ message, ...data }),
    );

  beforeAll(async () => {
    project = (await projectReady("check")).id;
    ({ creatorId: mine } = await dealWith(
      project,
      "Maya",
      "MAYA",
      new Date("2026-06-01T00:00:00Z"),
    ));
    // Three redeemed, on Pacific days July 10, August 10 and September 10 (17:00 UTC is morning there).
    await imported("revenuecat", { from: "2026-07-01", until: "2026-10-29" }, [
      ...redeemed("anon-a", "2026-07-10T17:00:00Z"),
      ...redeemed("anon-b", "2026-08-10T17:00:00Z"),
      ...redeemed("anon-c", "2026-09-10T17:00:00Z"),
    ]);
  });

  it("waits, holding nothing, until the offer is made and a vendor number is set", async () => {
    expect((await settle()).held).toBe(0);
    expect(logged.at(-1)).toMatchObject({ reason: "the program's offer isn't made yet" });
    // The program's offer, made before Maya's subscribers redeemed.
    await codes.beginOffer(connection.db, {
      projectId: project,
      product: PLAN,
      freePeriod: "ONE_MONTH",
      referenceName: "partners",
      createdAt: new Date("2026-07-01T00:00:00Z"),
    });
    await codes.advanceOffer(connection.db, project, ["making"], {
      status: "active",
      appleOfferId: "oc-1",
    });
    expect((await settle()).held).toBe(0);
    expect(logged.at(-1)).toMatchObject({
      reason: "App Store Connect has no vendor number, so Apple's per-code counts aren't read",
    });
  });

  it("holds the subscriber past Apple's count, the latest to redeem, once, as a hold of their lines alone", async () => {
    await connections.save(connection.db, {
      projectId: project,
      kind: "app-store-connect",
      settings: {
        issuerId: "57246542-96fe-1a63-e053-0824d011072a",
        keyId: "2X9R4HXF34",
        vendorNumber: "85000000",
      },
      secret: { ciphertext: "sealed", version: 1 },
    });
    await appleCounts({ "2026-07-10": 1, "2026-08-10": 1 });
    expect((await settle()).held).toBe(1);
    const [held] = await appleHolds();
    const third = (await money.attributions(connection.db, project)).find(
      (row) => row.subscriber === "anon-c",
    );
    expect(held).toMatchObject({ creatorId: mine, ref: third?.id, closedAt: null });
    expect(holdReasons.apple_count.holds).toBe("subscriber");
    // Run again, nothing more is held.
    expect((await settle()).held).toBe(0);
    expect(await appleHolds()).toHaveLength(1);
  });

  it("passes a code Apple counted as often, and never closes or deletes a hold itself", async () => {
    await appleCounts({ "2026-07-10": 1, "2026-08-10": 1, "2026-09-10": 1 });
    expect((await settle()).held).toBe(0);
    // The hold waits for the owner's look at payday; its lines are kept.
    expect(await appleHolds()).toHaveLength(1);
    expect((await money.lines(connection.db, [mine])).length).toBe(3);
  });
});

describe("rules.run: check_post", () => {
  it("makes a post's check once, at its latest time come, while the program is on", async () => {
    const project = await projectReady("rules");
    const { creatorId } = await dealWith(project.id, "Ivy", "IVY");
    const { post } = await posts.record(
      connection.db,
      project.id,
      {
        creatorId,
        url: "https://tiktok.com/@ivy/1",
        platform: "tiktok",
        postedOn: "2026-10-20",
        foundBy: null,
      },
      (made) => ({ day: made.postedOn, kind: "post", title: "Ivy's post", note: "", ref: made.id }),
    );
    const run = (now: Date) => runRules({ db: connection.db, log, now: () => now })();
    await run(new Date("2026-10-21T01:00:00Z"));
    await run(new Date("2026-10-21T02:00:00Z"));
    await run(new Date("2026-10-27T01:00:00Z"));
    const made = (await tasks.list(connection.db)).filter((task) => task.payload.post === post.id);
    expect(made.map((task) => [task.kind, task.dueAt?.toISOString(), task.projectId])).toEqual([
      ["check_post", "2026-10-27T00:00:00.000Z", project.id],
      ["check_post", "2026-10-21T00:00:00.000Z", project.id],
    ]);
    expect(made[0]?.title).toBe("Check Ivy's post, 7 days on");
  });
});
