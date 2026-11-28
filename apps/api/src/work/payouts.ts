import { payoutProviderOf } from "@piggy/connectors";
import { dayIn } from "@piggy/core";
import {
  creatorStages,
  type InviteStatus,
  openInviteStatuses,
  PAYOUT_BATCH,
  PayoutBatchPayload,
  paymentMethodOf,
  taxFormOf,
  yearEndOf,
} from "@piggy/creators";
import {
  type Creator,
  codes,
  creators,
  type Database,
  type Payout,
  type Project,
  payouts,
  proposals,
  type Queue,
} from "@piggy/db";
import { yearEndCard, yearOf, yearTotals } from "@piggy/earnings";
import type { Refusal } from "./creators.ts";
import { programMoney, programOf } from "./creators.ts";

/** A payout as the console shows it: its status, and the provider's words when it failed. */
const payoutView = (payout: Payout) => ({
  id: payout.id,
  creatorId: payout.creatorId,
  period: payout.period,
  amountCents: payout.amountCents,
  paymentMethod: payout.paymentMethod,
  status: payout.status,
  error: payout.error,
  createdAt: payout.createdAt,
  sentAt: payout.sentAt,
});

/**
 * **A project's payouts, as its Payouts page shows them:** each batch by
 * month with its status and payouts (each with its creator, amount, method,
 * status and statement, the failed ones with why), the check's last
 * numbers, each creator's year so far, and the provider's year-end card in
 * its month; with the program's currency and its provider's declaration.
 * Its days are the owner's, in `zone`.
 */
export const payoutsPage = async (
  db: Database,
  project: Pick<Project, "id" | "context">,
  zone: string,
  now = new Date(),
) => {
  const [batches, rows, program] = await Promise.all([
    proposals.ofKind(db, project.id, PAYOUT_BATCH),
    payouts.ofProject(db, project.id),
    programOf(db, project),
  ]);
  const statements = await payouts.statements(
    db,
    rows.map((row) => row.id),
  );
  const statementOf = (id: string) => {
    const found = statements.find((s) => s.payoutId === id);
    return found
      ? { paymentsCents: found.paymentsCents, refundsCents: found.refundsCents, lines: found.lines }
      : null;
  };
  const names = new Map(rows.map((row) => [row.creatorId, row]));
  const creatorsOf = new Map(
    rows.map((row) => [row.creatorId, { name: row.creatorName, country: row.country }]),
  );
  const { currency, provider } = programMoney(program, project);
  const year = yearOf(now, zone);
  const totals = yearTotals(rows, year, zone);
  const yearEnd = yearEndOf(program, provider);
  const card =
    yearEnd &&
    yearEndCard(rows, creatorsOf, { now, zone, provider, thresholdCents: yearEnd.thresholdCents });
  const lastCheck = batches
    .map((batch) => PayoutBatchPayload.safeParse(batch.payload))
    .find((parsed) => parsed.success)?.data?.check;
  return {
    batches: batches.map((batch) => {
      const payload = PayoutBatchPayload.safeParse(batch.payload);
      const period = payload.success ? payload.data.period : null;
      return {
        proposalId: batch.id,
        period,
        status: batch.status,
        summary: batch.summary,
        createdAt: batch.createdAt,
        decidedAt: batch.decidedAt,
        payouts: rows
          .filter((row) => row.proposalId === batch.id)
          .map((row) => ({
            ...payoutView(row),
            creatorName: row.creatorName,
            statement: statementOf(row.id),
          })),
      };
    }),
    check: lastCheck ?? null,
    year: {
      year,
      creators: [...totals]
        .map(([creatorId, totalCents]) => ({
          creatorId,
          name: names.get(creatorId)?.creatorName ?? "",
          totalCents,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    },
    /** The year-end card in the provider's filing month: its creators, its form and threshold. */
    yearEnd: card && yearEnd && { ...card, ...yearEnd },
    currency,
    provider,
  };
};

/**
 * **A creator's payee and payouts, for their page:** their invite to the
 * program's provider (its status, the onboarding link, the tax form on
 * file and when it runs out), every payout with its statement, and their
 * year so far, in the owner's `zone`.
 */
export const creatorPayouts = async (
  db: Database,
  project: Pick<Project, "id" | "context">,
  creator: Creator,
  zone: string,
  now = new Date(),
) => {
  const provider = payoutProviderOf(await programOf(db, project)).declaration;
  const [[payee], rows] = await Promise.all([
    payouts.payees(db, [creator.id]),
    payouts.ofCreators(db, [creator.id]),
  ]);
  const statements = await payouts.statements(
    db,
    rows.map((row) => row.id),
  );
  const year = yearOf(now, zone);
  const method = payee?.paymentMethod ?? paymentMethodOf(provider, creator.country);
  return {
    payee: payee
      ? {
          inviteStatus: payee.inviteStatus,
          onboardingUrl: payee.onboardingUrl,
          recipient: payee.recipientId !== null,
          paymentMethod: payee.paymentMethod,
          taxForm: taxFormOf(provider, payee.paymentMethod),
          taxFormOnFileAt: payee.taxFormOnFileAt,
          taxFormExpiresAt: payee.taxFormExpiresAt,
          error: payee.error,
          createdAt: payee.createdAt,
        }
      : null,
    paymentMethod: method,
    taxForm: taxFormOf(provider, method),
    payouts: rows.map((row) => ({
      ...payoutView(row),
      statement: statements.find((s) => s.payoutId === row.id) ?? null,
    })),
    year: { year, totalCents: yearTotals(rows, year, zone).get(creator.id) ?? 0 },
    today: dayIn(now, zone),
  };
};

/**
 * **Invite to the provider** (an owner action): a payee asked for, which
 * the worker makes at the program's provider at once (`payees.sync`), its
 * tax form required and `sendEmail` on. Refused for a creator with no
 * email, or whose invite is still open; a fresh invite replaces an
 * expired, declined or completed one, so a tax form that runs out is
 * renewed this way.
 */
export const inviteCreator = async (
  { db, queue }: { db: Database; queue: Pick<Queue, "sendPayeesSync"> },
  project: Pick<Project, "id" | "context">,
  creatorId: string,
): Promise<{ invited: true } | Refusal> => {
  const provider = payoutProviderOf(await programOf(db, project)).declaration;
  const creator = await creators.get(db, project.id, creatorId);
  if (!creator) return { refused: "no such creator in this project" };
  if (creator.email === null) return { refused: `${creator.name} has no email to invite` };
  const [payee] = await payouts.payees(db, [creator.id]);
  const open: readonly InviteStatus[] = openInviteStatuses;
  if (payee && open.includes(payee.inviteStatus)) {
    return {
      refused: `${creator.name}'s invite is open already; ${provider.title} hasn't answered it`,
    };
  }
  await payouts.ask(db, creator.id, paymentMethodOf(provider, creator.country));
  await queue.sendPayeesSync(project.id);
  return { invited: true };
};

/**
 * **End deal** (an owner action): the creator moves to `ended`, which ends
 * their running deal (the stage table), and their code is switched
 * off: an active one by the sweep, which deactivates it at Apple; one Apple
 * never made, here. Their subscribers keep earning for their window; only
 * new redemptions stop.
 */
export const endDeal = async (
  { db, queue }: { db: Database; queue: Pick<Queue, "sendCodesSweep"> },
  project: Pick<Project, "id">,
  creatorId: string,
): Promise<{ creator: Creator } | Refusal> => {
  const creator = await creators.get(db, project.id, creatorId);
  if (!creator) return { refused: "no such creator in this project" };
  const deal = await creators.runningDeal(db, creator.id);
  if (!deal) return { refused: `${creator.name} has no deal running` };
  if (!creatorStages[creator.stage].next.includes("ended")) {
    return { refused: `a creator in ${creatorStages[creator.stage].title} can't be ended` };
  }
  const [code] = await codes.ofDeals(db, [deal.id]);
  const moved = await db.transaction(async (tx) => {
    const done = await creators.move(tx, creator.id, creator.stage, "ended");
    if (!done) return undefined;
    if (code) {
      await codes.advance(tx, code.id, ["active"], { status: "deactivating" });
      await codes.advance(tx, code.id, ["waiting", "failed"], { status: "ended" });
    }
    return done;
  });
  if (!moved) return { refused: `${creator.name} moved meanwhile; read them again` };
  await queue.sendCodesSweep(project.id);
  return { creator: moved };
};
