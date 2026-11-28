import { payoutBatchProposal } from "@piggy/api/proposals";
import { mercuryPayouts } from "@piggy/connector-mercury";
import {
  PAYOUT_BATCH,
  type PayoutBatchPayload,
  paymentMethodOf,
  type StoreCheck,
  taxFormExpiresAt,
} from "@piggy/creators";
import { connect, creators, money, payouts, posts, projects, proposals } from "@piggy/db";
import { loadLocalEnv, requireEnv } from "@piggy/db/env";
import { testDatabaseOf } from "@piggy/db/testing";

/** The program's provider, as the sample's program names it. */
const mercury = mercuryPayouts.declaration;

/**
 * Before the payouts' pictures, on a look database already set up for the
 * creators' (`e2e/pictures-creators.ts`) and settled:
 * - Tidewise's program on; Maya Lin's failing post rechecked with its
 *   disclosure, closing her hold; her Mercury invite completed (a W-9),
 *   Luna Ortiz's made and still open, so the batch holds her;
 * - the program's minimum at $3, since the sample's creators earn a few
 *   dollars a month;
 * - August's batch approved and sent; September's approved and its payout
 *   to Maya failed (Mercury reversed it), its lines let go; October's
 *   waiting on the owner with them, its check within the threshold.
 * `over` as the first argument replaces October's with one whose check is
 * over the threshold, asking for a note.
 *
 * A test database only, written as the worker would, so no Mercury is
 * reached. Run again, it makes nothing twice. It prints Maya's and Luna's
 * ids, for `PIGGY_PICTURES_CREATOR` and `PIGGY_PICTURES_PAYEE`.
 *
 * `DATABASE_URL=<…/piggy_test_<namespace>_look> pnpm exec tsx e2e/pictures-payouts.ts [over]`
 */
loadLocalEnv();
const url = requireEnv("DATABASE_URL");
testDatabaseOf(url, "set up the payouts' pictures in");
const over = process.argv[2] === "over";

const DAY_MS = 86_400_000;
const at = (iso: string) => new Date(iso);

const checkOf = (verdict: "within" | "over", asOf: Date): StoreCheck => {
  const paidCents = 41_237 + 39_812 + 43_105;
  const owedCents = verdict === "within" ? 127_980 : 154_890;
  const iso = (days: number) => new Date(asOf.getTime() - days * DAY_MS).toISOString();
  return {
    verdict,
    paidCents,
    owedCents,
    deposits: 3,
    driftBps: ((owedCents - paidCents) * 10_000) / paidCents,
    thresholdBps: 1000,
    paidWindow: { from: iso(90), until: asOf.toISOString() },
    owedWindow: { from: iso(125), until: iso(35) },
  };
};

const { db, close } = connect(url);
try {
  const tidewise = await projects.bySlug(db, "tidewise");
  if (!tidewise) throw new Error("set up the creators' pictures first: no Tidewise");
  // The sample's creators earn a few dollars a month: a minimum of $3 lets each month pay.
  await creators.updateProgram(db, tidewise.id, tidewise.context.countries, {
    enabled: true,
    minimumCents: 300,
  });
  const all = await creators.list(db, tidewise.id);
  const maya = all.find((c) => c.name === "Maya Lin");
  const luna = all.find((c) => c.name === "Luna Ortiz");
  if (!maya || !luna) throw new Error("set up the creators' pictures first: no Maya or Luna");

  // Maya's second post rechecked: its disclosure added, so her hold closes and she is paid.
  for (const post of await posts.ofCreators(db, [maya.id])) {
    const [latest] = await posts.checks(db, [post.id]);
    if (latest && !latest.disclosed) {
      await posts.check(db, maya.id, {
        postId: post.id,
        disclosed: true,
        claimsOk: true,
        note: "#ad added to the caption.",
        evidenceUrl: null,
        checkedBy: null,
      });
    }
  }

  // Maya's invite completed in August; Luna's made, and waiting on her.
  const [mayaPayee] = await payouts.payees(db, [maya.id]);
  if (!mayaPayee) {
    const asked = await payouts.ask(db, maya.id, paymentMethodOf(mercury, maya.country));
    await payouts.invited(db, asked.id, {
      inviteId: "inv-maya",
      onboardingUrl: "https://app-sandbox.mercury.com/recipient-onboarding/inv-maya",
      status: "created",
    });
    const onFile = at("2026-08-03T16:20:00Z");
    await payouts.completed(db, asked.id, {
      recipientId: "rcp-maya",
      taxFormOnFileAt: onFile,
      taxFormExpiresAt: taxFormExpiresAt(mercury, asked.paymentMethod, onFile),
    });
  }
  const [lunaPayee] = await payouts.payees(db, [luna.id]);
  if (!lunaPayee) {
    const asked = await payouts.ask(db, luna.id, paymentMethodOf(mercury, luna.country));
    await payouts.invited(db, asked.id, {
      inviteId: "inv-luna",
      onboardingUrl: "https://app-sandbox.mercury.com/recipient-onboarding/inv-luna",
      status: "created",
    });
    await payouts.holdUntaxed(db, [luna.id]);
  }

  /** A batch of the lines payable by `asOf`, Maya's paid and Luna's held, as the worker writes it. */
  const batchAt = async (asOf: Date, verdict: "within" | "over"): Promise<PayoutBatchPayload> => {
    const unpaid = (await money.unpaid(db, tidewise.id)).filter((l) => l.payableAt <= asOf);
    const of = (id: string) => unpaid.filter((line) => line.creatorId === id);
    const sum = (lines: { amountCents: number }[]) => lines.reduce((t, l) => t + l.amountCents, 0);
    const lunas = of(luna.id);
    return {
      period: asOf.toISOString().slice(0, 7),
      asOf: asOf.toISOString(),
      payouts: [
        {
          creatorId: maya.id,
          creatorName: maya.name,
          amountCents: sum(of(maya.id)),
          paymentMethod: "ach",
          lineIds: of(maya.id).map((line) => line.id),
        },
      ],
      carried:
        lunas.length === 0
          ? []
          : [
              {
                creatorId: luna.id,
                creatorName: luna.name,
                amountCents: sum(lunas),
                lines: lunas.length,
                why: "held",
                reason: "No tax form on file with Mercury",
              },
            ],
      check: checkOf(verdict, asOf),
    };
  };

  const made = await proposals.ofKind(db, tidewise.id, PAYOUT_BATCH);
  /** Proposed by Piggy and approved by the owner, as on payday, unless that month's is there. */
  const approvedBatch = async (asOf: Date) => {
    const period = asOf.toISOString().slice(0, 7);
    if (made.some((row) => (row.payload as PayoutBatchPayload).period === period)) return;
    const payload = await batchAt(asOf, "within");
    if (payload.payouts.every((p) => p.lineIds.length === 0)) return;
    const proposal = await proposals.create(db, {
      projectId: tidewise.id,
      kind: PAYOUT_BATCH,
      payload,
      summary: payoutBatchProposal.summary(payload, { currency: "USD" }),
      proposedBy: null,
      // A proposal lapses by the database's clock: one for a past month is made now.
      expiresAt: new Date(Date.now() + 14 * DAY_MS),
    });
    await proposals.approve(db, proposal.id, "", (tx, waiting) =>
      payoutBatchProposal.apply(
        // The batch reaches nothing but its transaction and the note.
        { db: tx, note: "", pagesUrl: null, references: { sign: () => "", read: () => undefined } },
        waiting,
        null,
      ),
    );
    return (await payouts.inStatus(db, tidewise.id, ["approved"]))[0];
  };

  const august = await approvedBatch(at("2026-08-15T14:00:00Z"));
  if (august) {
    await payouts.advance(db, august.id, ["approved"], {
      status: "sent",
      transactionId: "txn-aug-maya",
      sentAt: at("2026-08-17T15:00:00Z"),
    });
  }
  const september = await approvedBatch(at("2026-09-15T14:00:00Z"));
  if (september) {
    await payouts.advance(db, september.id, ["approved"], {
      status: "pending",
      transactionId: "txn-sep-maya",
    });
    await payouts.fail(db, september.id, ["pending"], "Mercury says the transaction is reversed");
  }

  // October's, waiting on the owner: within the threshold, or, asked, over it.
  const october = at("2026-10-15T14:00:00Z");
  const waiting = await proposals.waitingOf(db, tidewise.id, PAYOUT_BATCH);
  const want = over ? "over" : "within";
  if ((waiting?.payload as PayoutBatchPayload | undefined)?.check.verdict !== want) {
    if (waiting) await proposals.decline(db, waiting.id, "");
    const payload = await batchAt(october, want);
    await proposals.create(db, {
      projectId: tidewise.id,
      kind: PAYOUT_BATCH,
      payload,
      summary: payoutBatchProposal.summary(payload, { currency: "USD" }),
      proposedBy: null,
      expiresAt: new Date(Date.now() + 14 * DAY_MS),
    });
  }
  console.log(`the payouts' pictures: Maya is ${maya.id}, Luna is ${luna.id}; October ${want}`);
} finally {
  await close();
}
