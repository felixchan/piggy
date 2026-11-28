import { payoutProviderFor } from "@piggy/connectors";
import { currencyOf, dayIn, type Log } from "@piggy/core";
import {
  holdReasons,
  holdTitle,
  PAYOUT_BATCH,
  PayoutBatchPayload,
  payoutBatchSummary,
  periodOf,
  programCurrencyRefusal,
  storeCheckRules,
} from "@piggy/creators";
import {
  creators,
  type Database,
  type Hold,
  ledger,
  money,
  type Proposal,
  payouts,
  posts,
  projects,
  proposals,
} from "@piggy/db";
import { PROPOSAL_DAYS, type ProposalStatus } from "@piggy/door";
import { type Deposit, proposeBatch, storeCheck } from "@piggy/earnings";
import { type PayoutsFor, PROVIDER_TIMEOUT_MS, type ProjectPayouts } from "./provider.ts";

const DAY_MS = 86_400_000;

export interface ProposeDeps {
  db: Database;
  payoutsFor: PayoutsFor;
  log: Log;
  /** The owner's zone: payday, and the batch's month. */
  zone: string;
  now?: () => Date;
}

/** Whether a counterparty is one of the stores, by any of the names its payouts arrive under. */
const isStore = (names: readonly string[]) => (counterparty: string | null | undefined) =>
  counterparty !== null &&
  counterparty !== undefined &&
  names.some((name) => counterparty.toLowerCase().includes(name.toLowerCase()));

/**
 * The stores' deposits into the provider's account over the check's
 * window: the incoming transactions it has sent whose counterparty is a
 * store. With the provider not open, none: the check is then too early to
 * tell.
 */
const depositsOf = async (
  opened: ProjectPayouts | { waits: string },
  now: Date,
): Promise<Deposit[]> => {
  if ("waits" in opened) return [];
  const since = new Date(now.getTime() - storeCheckRules.windowDays * DAY_MS);
  const store = isStore(opened.account.storeNames);
  return (await opened.account.transactions(since))
    .filter((t) => t.amountCents > 0 && t.state === "sent" && store(t.counterparty))
    .map((t) => ({ amountCents: t.amountCents, postedAt: t.postedAt ?? t.createdAt }));
};

/** Why a project's batch isn't proposed, or null when it is to be. */
const waits = async (db: Database, projectId: string): Promise<string | null> => {
  const project = await projects.byId(db, projectId);
  if (!project) return "no such project";
  const program = await creators.program(db, projectId, project.context.countries);
  if (!program.enabled) return "the creator program is off";
  if (await proposals.waitingOf(db, projectId, PAYOUT_BATCH)) return "a batch waits on the owner";
  return null;
};

/**
 * **One project's batch, proposed:**
 * 1. each creator with payable lines whose tax form the provider doesn't
 *    hold is held with `no_tax_form`;
 * 2. `batch()` over the unpaid lines, `asOf` now, the program's
 *    minimum, and the open holds: a creator's, and a subscriber's lines
 *    held by the check against Apple's counts (keyed by the attribution);
 * 3. the check of what the stores paid against what the ledger says they
 *    owed;
 * 4. one `payout_batch` proposal, proposed by Piggy itself. A month with
 *    nothing to pay proposes nothing.
 */
export const proposeProject = async (
  { db, payoutsFor, zone, now: clock = () => new Date() }: ProposeDeps,
  projectId: string,
): Promise<{ proposal: Proposal } | { waits: string }> => {
  const waiting = await waits(db, projectId);
  if (waiting !== null) return { waits: waiting };
  const now = clock();
  const project = await projects.byId(db, projectId);
  if (!project) return { waits: "no such project" };
  const program = await creators.program(db, projectId, project.context.countries);
  // The program's money: a currency it can run in, and a provider that pays in it.
  const currency = currencyOf(project.context);
  const refused = programCurrencyRefusal(currency);
  if (refused !== null) return { waits: refused };
  const chosen = payoutProviderFor(program, currency);
  if ("waits" in chosen) return chosen;
  const provider = chosen.provider.declaration;
  const lines = await money.unpaid(db, projectId);
  const ids = [...new Set(lines.map((line) => line.creatorId))];
  const payable = [...new Set(lines.filter((l) => l.payableAt <= now).map((l) => l.creatorId))];
  await payouts.holdUntaxed(db, await payouts.untaxed(db, payable, now));
  const [open, named] = await Promise.all([
    posts.holds(db, ids),
    creators.byIds(db, projectId, ids),
  ]);
  // Each open hold holds what its reason says: the creator, or one subscriber's lines (its ref the attribution).
  const heldBy = {
    creator: { into: new Map<string, string>(), key: (hold: Hold) => hold.creatorId },
    subscriber: { into: new Map<string, string>(), key: (hold: Hold) => hold.ref ?? "" },
  } as const;
  for (const hold of open) {
    const { into, key } = heldBy[holdReasons[hold.reason].holds];
    if (!into.has(key(hold))) into.set(key(hold), holdTitle(hold.reason, provider));
  }
  const opened = await payoutsFor(projectId, AbortSignal.timeout(PROVIDER_TIMEOUT_MS));
  const check = storeCheck(
    await depositsOf(opened, now),
    await ledger.events(db, projectId, { until: now }),
    { now, lagDays: program.checkLagDays, thresholdBps: program.checkThresholdBps },
  );
  const payload = proposeBatch({
    lines: lines.map((line) => ({
      id: line.id,
      creator: line.creatorId,
      subscriber: line.attributionId,
      amountCents: line.amountCents,
      payableAt: line.payableAt,
    })),
    held: heldBy.creator.into,
    heldSubscribers: heldBy.subscriber.into,
    creators: new Map(named.map((c) => [c.id, { name: c.name, country: c.country }])),
    asOf: now,
    minimumCents: program.minimumCents,
    check,
    provider,
    zone,
  });
  if (payload === null) return { waits: "nothing to pay this month" };
  const proposal = await proposals.create(db, {
    projectId,
    kind: PAYOUT_BATCH,
    payload,
    summary: payoutBatchSummary(payload, currency),
    proposedBy: null,
    expiresAt: new Date(now.getTime() + PROPOSAL_DAYS * DAY_MS),
  });
  return { proposal };
};

/**
 * **`payouts.propose`, daily at 09:00 in the owner's zone:** each project whose
 * program is on proposes its batch on its payday, or on any day after it in
 * the month while the month has no batch yet, so a payday whose run
 * failed is caught up the next morning. Asked for one project, it proposes
 * that one's whatever the day.
 */
export const proposePayouts =
  (deps: ProposeDeps) =>
  async ({ projectId }: { projectId?: string }): Promise<void> => {
    const { db, log, zone, now = () => new Date() } = deps;
    const projectIds = projectId === undefined ? await payoutsDue(db, now(), zone) : [projectId];
    for (const id of projectIds) {
      const made = await proposeProject(deps, id);
      if ("waits" in made) log("no batch proposed", { projectId: id, reason: made.waits });
      else log("batch proposed", { projectId: id, proposalId: made.proposal.id });
    }
  };

/** A month's batch counts as made unless its approval failed: then the month is still owed one. */
const madeStatuses: readonly ProposalStatus[] = ["waiting", "approved", "declined", "expired"];

/** Whether a project has a batch for a month already. */
const hasBatch = async (db: Database, projectId: string, period: string): Promise<boolean> =>
  (await proposals.ofKind(db, projectId, PAYOUT_BATCH)).some(
    (batch) =>
      madeStatuses.includes(batch.status) &&
      PayoutBatchPayload.safeParse(batch.payload).data?.period === period,
  );

/**
 * The projects whose program is on, whose payday has come this month, and
 * whose month has no batch yet.
 */
const payoutsDue = async (db: Database, now: Date, zone: string): Promise<string[]> => {
  const day = Number(dayIn(now, zone).slice(8, 10));
  const period = periodOf(now, zone);
  const due: string[] = [];
  for (const id of await creators.enabledProjects(db)) {
    const project = await projects.byId(db, id);
    if (!project) continue;
    const { payday } = await creators.program(db, id, project.context.countries);
    if (day >= payday && !(await hasBatch(db, id, period))) due.push(id);
  }
  return due;
};
