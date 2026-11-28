import { AppStoreConnectSettings } from "@piggy/connector-app-store-connect";
import { addDays, type Day, dayIn, type Log, metrics } from "@piggy/core";
import {
  type Attribution as AttributionRow,
  codes,
  connections,
  creators,
  type Database,
  type Deal,
  imports,
  ledger,
  money,
  type ProgramOffer,
  projects,
} from "@piggy/db";
import {
  type Attribution,
  appleCountLagDays,
  attribute,
  type EarningEvent,
  earnings,
  redemptionCheck,
  type Terms,
} from "@piggy/earnings";

/**
 * **The terms in force at an attribution:** the creator's first deal that
 * hadn't ended by then. A subscriber is brought by a deal running when
 * they redeem, since the word and the code are made by it; one met
 * before any deal (a word the app recorded early) is the first deal's.
 * A subscriber brought after the creator's deals ended earns nothing.
 */
export const termsAt =
  (deals: readonly Deal[]) =>
  (creatorId: string, at: Date): Terms | undefined => {
    const running = deals
      .filter((deal) => deal.creatorId === creatorId)
      .sort((a, b) => a.approvedAt.getTime() - b.approvedAt.getTime())
      .find((deal) => deal.endedAt === null || deal.endedAt > at);
    return running && { shareBps: running.shareBps, windowMonths: running.windowMonths };
  };

export interface Settled {
  attributed: number;
  lines: number;
  unpriced: number;
  /** Subscribers newly held by the check against Apple's counts. */
  held: number;
}

/** The metric Apple's per-code counts are imported as, and the zone its days are in. */
const COUNTS = "store.code_redemptions" as const;

/** What the check against Apple's counts reads before it can compare. */
interface CheckFacts {
  offer: ProgramOffer | undefined;
  vendorNumber: string | undefined;
  /** The last day the latest App Store Connect import that succeeded asked Apple for. */
  lastRead: Day | undefined;
}

/**
 * **What the check waits for, each a row:** the program's offer made, a
 * vendor number to ask Sales and Trends with, and an import that has read
 * it. Until then nothing is compared, so nothing is held.
 */
const checkWaits: readonly { why: string; waits: (facts: CheckFacts) => boolean }[] = [
  { why: "the program's offer isn't made yet", waits: ({ offer }) => offer?.status !== "active" },
  {
    why: "App Store Connect has no vendor number, so Apple's per-code counts aren't read",
    waits: ({ vendorNumber }) => vendorNumber === undefined,
  },
  { why: "no App Store Connect import has succeeded yet", waits: ({ lastRead }) => !lastRead },
];

/**
 * **The check against Apple's per-code counts**, over the
 * days from the program's offer to the last one Apple's report is trusted
 * for: each creator's subscribers by their word on iOS against Apple's
 * redemptions of their code. The excess subscribers' lines are held
 * (`apple_count`), for the owner's look at payday; never paid by themselves,
 * never deleted. Answers how many were newly held.
 */
const checkAgainstApple = async (
  db: Database,
  projectId: string,
  { events, kept, log }: { events: EarningEvent[]; kept: AttributionRow[]; log: Log },
): Promise<number> => {
  const [offer, connection, lastImport] = await Promise.all([
    codes.offerOf(db, projectId),
    connections.get(db, projectId, "app-store-connect"),
    imports.lastSucceeded(db, projectId, "app-store-connect"),
  ]);
  const facts: CheckFacts = {
    offer,
    vendorNumber: AppStoreConnectSettings.shape.vendorNumber.safeParse(
      connection?.settings.vendorNumber,
    ).data,
    lastRead: lastImport?.until,
  };
  const waits = checkWaits.find((row) => row.waits(facts));
  if (waits || !offer || !facts.lastRead) {
    log("check waits", { projectId, reason: waits?.why });
    return 0;
  }
  const { zone } = metrics[COUNTS];
  const from = dayIn(offer.createdAt, zone);
  const until = addDays(facts.lastRead, -appleCountLagDays);
  if (until < from) return 0;
  const [words, counted] = await Promise.all([
    creators.words(db, projectId),
    ledger.facts(db, projectId, { from, until, metrics: [COUNTS] }),
  ]);
  const compared = redemptionCheck({
    attributions: kept.map((row) => ({
      id: row.id,
      subscriber: row.subscriber,
      creator: row.creatorId,
    })),
    events,
    offer: offer.referenceName,
    words: new Map(words.map((row) => [row.id, row.word])),
    apple: counted.flatMap((fact) =>
      fact.dims.offerCode === undefined
        ? []
        : [{ code: fact.dims.offerCode, day: fact.day, redemptions: fact.value }],
    ),
    from,
    until,
    zone,
  });
  for (const row of compared.filter((row) => row.excess.length > 0)) {
    log("check found more than Apple counted", { projectId, ...row, excess: row.excess.length });
  }
  return money.holdSubscribers(
    db,
    "apple_count",
    compared.flatMap((row) =>
      row.excess.map((attributionId) => ({ creatorId: row.creator, attributionId })),
    ),
  );
};

/**
 * **Settling a project's creators:** the earnings arithmetic over the
 * project's production events, written once, then checked against Apple.
 * 1. Attribution, by the word the app recorded (`$campaign`): each
 *    subscriber not yet attributed gets their row. A row already written
 *    never changes.
 * 2. Earnings, with the terms in force at each attribution: each line not
 *    yet written is. An existing line never changes; a correction is a new
 *    line (a refund).
 * 3. The check against Apple's per-code counts, holding any excess.
 * Run twice, it writes nothing the second time.
 */
export const settleProject = async (
  db: Database,
  projectId: string,
  now = new Date(),
  log: Log = () => {},
): Promise<Settled> => {
  const project = await projects.byId(db, projectId);
  if (!project) return { attributed: 0, lines: 0, unpriced: 0, held: 0 };
  const [program, events, words, deals] = await Promise.all([
    creators.program(db, projectId, project.context.countries),
    ledger.events(db, projectId, { until: now }),
    creators.words(db, projectId),
    creators.projectDeals(db, projectId),
  ]);
  const found = attribute(events, {
    campaign: new Map(words.map((row) => [row.word.toLowerCase(), row.id])),
  });
  const attributed = await money.attribute(
    db,
    projectId,
    [...found.values()].map((row) => ({
      subscriber: row.subscriber,
      creatorId: row.creator,
      source: row.source,
      eventId: row.eventId,
      attributedAt: row.at,
    })),
  );

  // What is kept is what counts: a row written before stays as it was.
  const kept = await money.attributions(db, projectId);
  const byId = new Map(kept.map((row) => [row.subscriber, row.id]));
  const standing = new Map<string, Attribution>(
    kept.map((row) => [
      row.subscriber,
      {
        subscriber: row.subscriber,
        creator: row.creatorId,
        source: row.source as Attribution["source"],
        eventId: row.eventId,
        at: row.attributedAt,
      },
    ]),
  );
  const made = earnings(events, standing, termsAt(deals), {
    holdDays: program.holdDays,
    refundGraceDays: program.refundGraceDays,
  });
  const lines = await money.earn(
    db,
    made.lines.flatMap((line) => {
      const attributionId = byId.get(line.subscriber);
      return attributionId === undefined
        ? []
        : [
            {
              attributionId,
              eventId: line.eventId,
              type: line.type,
              proceedsCents: line.proceedsCents,
              shareBps: line.shareBps,
              amountCents: line.amountCents,
              occurredAt: line.occurredAt,
              payableAt: line.payableAt,
            },
          ];
    }),
  );
  const held = await checkAgainstApple(db, projectId, { events, kept, log });
  return { attributed, lines, unpriced: made.unpriced, held };
};

/** **`creators.settle`:** one project, or, hourly, every project with creators. */
export const settleCreators =
  ({ db, log, now = () => new Date() }: { db: Database; log: Log; now?: () => Date }) =>
  async ({ projectId }: { projectId?: string }): Promise<void> => {
    const projectIds =
      projectId === undefined ? await creators.projectsWithCreators(db) : [projectId];
    for (const id of projectIds) {
      const settled = await settleProject(db, id, now(), log);
      if (settled.attributed > 0 || settled.lines > 0 || settled.held > 0)
        log("creators settled", { projectId: id, ...settled });
    }
  };
