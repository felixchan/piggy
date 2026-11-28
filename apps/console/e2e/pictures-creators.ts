import { createHash, randomBytes } from "node:crypto";
import { type CreatorStage, dealLine, type NewChannel, programOfferRules } from "@piggy/creators";
import { agents, codes, connect, creators, openQueue, posts, projects, proposals } from "@piggy/db";
import { loadLocalEnv, requireEnv } from "@piggy/db/env";
import { testDatabaseOf } from "@piggy/db/testing";

/**
 * Before the creators' pictures, on a look database already migrated,
 * seeded, given the test owner and the sample with creators
 * (`PIGGY_SAMPLE_CREATORS=1`), with the app running on it:
 * - Assistant, an agent with the read, creators and propose scopes;
 * - Tidewise's program offer, made at Apple;
 * - Tidewise's creators across the pipeline: Maya and Luna active with
 *   their deals (Maya's code active, Luna's waiting for her signature),
 *   and a candidate, a contacted, a replied and an agreed one;
 * - Maya's notes, two posts, one check passing and one failing (a hold);
 * - Ava's deal waiting on the owner, with a fee from the menu;
 * - the worker asked to settle Tidewise, so Maya's money is written.
 *
 * A test database only. Run again, it makes nothing twice. It prints
 * Maya's id, for `PIGGY_PICTURES_CREATOR`.
 *
 * `DATABASE_URL=<…/piggy_test_<namespace>_look> pnpm exec tsx e2e/pictures-creators.ts`
 */
loadLocalEnv();
const url = requireEnv("DATABASE_URL");
testDatabaseOf(url, "set up the creators' pictures in");

const DAY_MS = 86_400_000;
const unheldKey = () => {
  const key = `pig_${randomBytes(32).toString("base64url")}`;
  return { keyHash: createHash("sha256").update(key).digest("hex"), keyPrefix: key.slice(0, 8) };
};
const tiktok = (handle: string, followers: number, engagement: number): NewChannel => ({
  platform: "tiktok",
  handle,
  url: `https://www.tiktok.com/@${handle}`,
  measured: { followers, engagement, audienceCountries: ["us", "au"] },
});

const { db, close } = connect(url);
const queue = await openQueue(url, "producer", "America/Chicago");
try {
  const tidewise = await projects.bySlug(db, "tidewise");
  if (!tidewise) throw new Error("write the sample with creators first: no Tidewise");
  const assistant =
    (await agents.byName(db, "assistant")) ??
    (await agents.create(db, {
      name: "assistant",
      title: "Assistant",
      scopes: ["read", "creators", "propose"],
      caps: {},
      projects: [],
      ...unheldKey(),
    }));
  const program = await creators.program(db, tidewise.id, tidewise.context.countries);
  const existing = await creators.list(db, tidewise.id);
  const named = (name: string) => existing.find((creator) => creator.name === name);

  /** A creator found by Assistant, moved along the stages given; one already there is left as it is. */
  const add = async (
    name: string,
    country: string,
    channels: NewChannel[],
    stages: readonly CreatorStage[],
  ) => {
    const found = named(name);
    if (found) return found;
    const made = await creators.create(db, {
      projectId: tidewise.id,
      name,
      country,
      email: `${name.split(" ")[0]?.toLowerCase()}@example.com`,
      emailSourceUrl: `https://linktr.ee/${channels[0]?.handle}`,
      foundBy: assistant.id,
      channels,
    });
    let stage: CreatorStage = "candidate";
    for (const next of stages) {
      await creators.move(db, made.id, stage, next);
      stage = next;
    }
    return made;
  };

  /** An active creator: agreed, then a deal approved long ago, their word, and their code waiting. */
  const active = async (name: string, word: string, channels: NewChannel[]) => {
    const found = named(name);
    if (found) return found;
    const made = await add(name, "us", channels, ["contacted", "replied", "agreed"]);
    await db.transaction(async (tx) => {
      const deal = await creators.recordDeal(tx, {
        creatorId: made.id,
        proposalId: null,
        shareBps: program.shareBps,
        windowMonths: program.windowMonths,
        freePeriod: program.freePeriod,
        feeCents: null,
        approvedAt: new Date("2025-06-01T00:00:00Z"),
      });
      await creators.chooseWord(tx, made.id, word);
      await creators.move(tx, made.id, "agreed", "active");
      await codes.queue(tx, { dealId: deal.id, projectId: tidewise.id });
    });
    return made;
  };

  const maya = await active("Maya Lin", "MAYA", [
    tiktok("maya.sun", 41_200, 0.058),
    {
      platform: "instagram",
      handle: "maya.lin.sun",
      url: "https://www.instagram.com/maya.lin.sun",
      measured: { followers: 18_900, engagement: 0.031, audienceCountries: ["us"] },
    },
  ]);
  await active("Luna Ortiz", "LUNA", [tiktok("luna.uv", 12_400, 0.072)]);
  await add("Kai Moana", "nz", [tiktok("kai.moana", 8_100, 0.064)], []);
  await add("Priya Shah", "au", [tiktok("priya.skin", 22_300, 0.044)], ["contacted"]);
  await add("Tom Reyes", "us", [tiktok("tom.outdoors", 56_000, 0.029)], ["contacted", "replied"]);
  const ava = await add(
    "Ava Lin",
    "au",
    [tiktok("ava.beach", 9_800, 0.081)],
    ["contacted", "replied", "agreed"],
  );

  // The program's offer made at Apple, and Maya's code inside it, as the worker leaves them.
  await codes.beginOffer(db, {
    projectId: tidewise.id,
    product: "6740000002",
    freePeriod: program.freePeriod,
    referenceName: programOfferRules.referenceName,
  });
  await codes.advanceOffer(db, tidewise.id, ["making"], {
    status: "active",
    appleOfferId: "oc-0001",
  });
  const [mayaDeal] = await creators.deals(db, [maya.id]);
  const [mayaCode] = await codes.ofDeals(db, [mayaDeal?.id ?? ""]);
  if (mayaCode?.status === "waiting" && mayaDeal) {
    await codes.advance(db, mayaCode.id, ["waiting"], {
      status: "active",
      appleCodeId: "occ-0001",
    });
    await creators.activateDeal(db, mayaDeal.id);
  }

  if ((await creators.notes(db, maya.id)).length === 0) {
    await creators.note(
      db,
      maya.id,
      "Posts about sun safety for runners. Replied within a day; prefers TikTok for the first video.",
      assistant.id,
    );
    await creators.note(db, maya.id, "Agreed to a first video in the week of the 20th.", null);
  }

  if ((await posts.ofCreators(db, [maya.id])).length === 0) {
    const post = async (url: string, postedOn: string) =>
      (
        await posts.record(
          db,
          tidewise.id,
          { creatorId: maya.id, url, platform: "tiktok", postedOn, foundBy: assistant.id },
          (made) => ({
            day: made.postedOn,
            kind: "post",
            title: "Maya Lin's post",
            note: made.url,
            ref: made.id,
          }),
        )
      ).post;
    const first = await post("https://www.tiktok.com/@maya.sun/video/7431", "2026-10-12");
    await posts.check(db, maya.id, {
      postId: first.id,
      disclosed: true,
      claimsOk: true,
      note: "#ad in the caption, and Paid partnership on.",
      evidenceUrl: null,
      checkedBy: assistant.id,
    });
    const second = await post("https://www.tiktok.com/@maya.sun/video/7502", "2026-10-27");
    await posts.check(db, maya.id, {
      postId: second.id,
      disclosed: false,
      claimsOk: true,
      note: "No #ad and no Paid partnership label.",
      evidenceUrl: null,
      checkedBy: assistant.id,
    });
  }

  const waitingDeal = (await proposals.list(db, { proposedBy: assistant.id })).find(
    (row) => row.kind === "deal",
  );
  if (!waitingDeal) {
    const payload = {
      creatorId: ava.id,
      creatorName: ava.name,
      word: "AVA",
      shareBps: program.shareBps,
      windowMonths: program.windowMonths,
      freePeriod: program.freePeriod,
      feeCents: 10_000,
    };
    await proposals.create(db, {
      projectId: tidewise.id,
      kind: "deal",
      payload,
      summary: `${ava.name}: ${dealLine(payload, "USD")}`,
      proposedBy: assistant.id,
      expiresAt: new Date(Date.now() + 14 * DAY_MS),
    });
  }

  await queue.sendSettle(tidewise.id);
  console.log(`the creators' pictures: Tidewise's pipeline; Maya is ${maya.id}`);
} finally {
  await queue.stop();
  await close();
}
