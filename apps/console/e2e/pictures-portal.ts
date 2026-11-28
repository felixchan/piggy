import { mercuryPayouts } from "@piggy/connector-mercury";
import {
  invitationOwner,
  invitationPath,
  PAYOUT_BATCH,
  programOfferRules,
  taxFormExpiresAt,
} from "@piggy/creators";
import { codes, connect, creators, money, payouts, portal, projects, proposals } from "@piggy/db";
import { loadLocalEnv, requireEnv } from "@piggy/db/env";
import { testDatabaseOf } from "@piggy/db/testing";
import { keyringFromEnv, signReference } from "@piggy/secrets";

/**
 * Before the portal's pictures, on a look database already
 * migrated, seeded (Tidewise's theme, its hosts and its agreement) and given
 * the test owner:
 * - Tidewise's two hosts moved to the Mac's loopback, `localhost:<port>` for
 *   the code pages and `127.0.0.1:<port>` for the creators, with a
 *   placeholder App Store id and Android package;
 * - Tidewise's program offer, active at Apple;
 * - Maya Sun (US, MAYA): her deal signed, her code active inside it, four
 *   subscribers' lines (some paid, some in the hold),
 *   September's payout sent with its statement, her W-9 on file;
 * - Ava Reyes (AU, AVA): her deal approved and not yet signed, for the
 *   agreement's picture.
 *
 * A test database only, written as the worker would, so nothing outside
 * is reached. Run again, it makes nothing twice. It prints Ava's invitation
 * path and Maya's statement id.
 *
 * `DATABASE_URL=<…/piggy_test_<namespace>_look> pnpm exec tsx e2e/pictures-portal.ts <port>`
 */
loadLocalEnv();
const url = requireEnv("DATABASE_URL");
testDatabaseOf(url, "set up the portal's pictures in");
const port = Number(process.argv[2] ?? 4541);

const DAY_MS = 86_400_000;
const now = new Date();
const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS);

const { db, close } = connect(url);
try {
  const tidewise = await projects.bySlug(db, "tidewise");
  if (!tidewise?.theme) throw new Error("seed the look database first: Tidewise has no theme");
  await projects.update(db, "tidewise", {
    context: { ...tidewise.context, appStoreId: "6450000000" },
  });
  await creators.updateProgram(db, tidewise.id, tidewise.context.countries, {
    goHost: `localhost:${port}`,
    creatorsHost: `127.0.0.1:${port}`,
    androidPackage: "com.example.tidewise",
    androidOfferTag: "partners",
    agreementVersion: "v0",
    holdDays: 45,
  });

  /** A creator with their deal approved and their code waiting, as an approval leaves them. */
  const dealt = async (name: string, word: string, country: string, email: string) => {
    const found = (await creators.list(db, tidewise.id)).find((c) => c.name === name);
    if (found) {
      const [deal] = await creators.deals(db, [found.id]);
      const [code] = await codes.ofDeals(db, [deal?.id ?? ""]);
      if (deal && code) return { creator: found, deal, code };
    }
    const creator = await creators.create(db, {
      projectId: tidewise.id,
      name,
      email,
      country,
      emailSourceUrl: null,
      foundBy: null,
      channels: [
        {
          platform: "tiktok",
          handle: `${word.toLowerCase()}.look`,
          url: `https://tiktok.com/@${word.toLowerCase()}`,
        },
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
        approvedAt: daysAgo(120),
      });
      await creators.chooseWord(tx, creator.id, word);
      await creators.move(tx, creator.id, "candidate", "active");
      const code = await codes.queue(tx, { dealId: deal.id, projectId: tidewise.id });
      return { creator, deal, code };
    });
  };

  const maya = await dealt("Maya Sun", "MAYA", "us", "maya@example.com");
  const ava = await dealt("Ava Reyes", "AVA", "au", "ava@example.com");

  // The program's offer made at Apple; Maya signed, and her code made inside it.
  await codes.beginOffer(db, {
    projectId: tidewise.id,
    product: "6740000001",
    freePeriod: "ONE_MONTH",
    referenceName: programOfferRules.referenceName,
  });
  await codes.advanceOffer(db, tidewise.id, ["making"], {
    status: "active",
    appleOfferId: "oc-0001",
  });
  await db.transaction((tx) =>
    portal.accept(tx, {
      dealId: maya.deal.id,
      creatorId: maya.creator.id,
      version: "v0",
      textHash: "0".repeat(64),
      typedName: "Maya Sun",
      at: daysAgo(118),
    }),
  );
  await codes.advance(db, maya.code.id, ["waiting"], { status: "active", appleCodeId: "occ-0001" });

  // Her four subscribers: $4.00 a month each, her half; the last two still in the hold.
  const subscribers = ["a", "b", "c", "d"].map((s) => `look-${s}`);
  await money.attribute(
    db,
    tidewise.id,
    subscribers.map((subscriber, i) => ({
      subscriber,
      creatorId: maya.creator.id,
      source: "campaign",
      eventId: `look-redeemed-${i}`,
      attributedAt: daysAgo(110 - i * 10),
    })),
  );
  const mine = (await money.attributions(db, tidewise.id)).filter((a) =>
    subscribers.includes(a.subscriber),
  );
  await money.earn(
    db,
    mine.flatMap((attribution, i) =>
      [0, 1, 2].map((month) => {
        const occurredAt = daysAgo(80 - i * 10 - month * 30);
        return {
          attributionId: attribution.id,
          eventId: `look-${attribution.subscriber}-${month}`,
          type: month === 0 ? ("purchased" as const) : ("renewed" as const),
          proceedsCents: 800,
          shareBps: 5000,
          amountCents: 400,
          occurredAt,
          payableAt: new Date(occurredAt.getTime() + 45 * DAY_MS),
        };
      }),
    ),
  );

  // Her W-9 on file with Mercury.
  const [payee] = await payouts.payees(db, [maya.creator.id]);
  if (!payee) {
    const asked = await payouts.ask(db, maya.creator.id, "ach", { sendEmail: false });
    await payouts.invited(db, asked.id, {
      inviteId: "inv-look",
      onboardingUrl: "https://app-sandbox.mercury.com/recipient-onboarding/inv-look",
      status: "created",
    });
    await payouts.completed(db, asked.id, {
      recipientId: "rcp-look",
      taxFormOnFileAt: daysAgo(100),
      taxFormExpiresAt: taxFormExpiresAt(mercuryPayouts.declaration, "ach", daysAgo(100)),
    });
  }

  // September's payout, sent, with its statement: the lines payable by then.
  const period = "2026-09";
  if ((await payouts.ofCreators(db, [maya.creator.id])).length === 0) {
    const lines = (await money.lines(db, [maya.creator.id])).filter(
      (line) => line.payableAt <= daysAgo(30) && line.payoutId === null,
    );
    const amountCents = lines.reduce((sum, line) => sum + line.amountCents, 0);
    const batch = await proposals.create(db, {
      projectId: tidewise.id,
      kind: PAYOUT_BATCH,
      payload: { period },
      summary: `Payouts for ${period}`,
      proposedBy: null,
      expiresAt: new Date(now.getTime() + 14 * DAY_MS),
    });
    const [made] = await db.transaction((tx) =>
      payouts.approveBatch(tx, {
        projectId: tidewise.id,
        proposalId: batch.id,
        period,
        payouts: [
          {
            creatorId: maya.creator.id,
            amountCents,
            paymentMethod: "ach",
            lineIds: lines.map((line) => line.id),
            paymentsCents: amountCents,
            refundsCents: 0,
          },
        ],
      }),
    );
    await payouts.advance(db, made?.id ?? "", ["approved"], {
      status: "sent",
      transactionId: "txn-look",
      sentAt: daysAgo(15),
    });
    await payouts.statementSent(db, made?.id ?? "", daysAgo(15));
  }
  const [paid] = await payouts.ofCreators(db, [maya.creator.id]);
  const [statement] = await payouts.statements(db, [paid?.id ?? ""]);

  const token = signReference(keyringFromEnv(), invitationOwner(tidewise.id), ava.deal.id);
  console.log(
    JSON.stringify({
      maya: maya.creator.id,
      ava: ava.creator.id,
      avaInvitation: invitationPath(token),
      statement: statement?.id,
    }),
  );
} finally {
  await close();
}
