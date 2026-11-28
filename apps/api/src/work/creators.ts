import { payoutProviderOf } from "@piggy/connectors";
import { currencyOf, dayOf } from "@piggy/core";
import {
  type ChannelMeasurement,
  type CodeReadiness,
  type CreatorStage,
  type CreatorUpdate,
  codeWaitOf,
  creatorStages,
  DEAL_STAGE,
  moveRefusal,
  type NewCreator,
  type NewPost,
  type NewPostCheck,
  offerWaitOf,
  type PayoutDeclaration,
  type ProgramSettings,
  payCurrencyRefusal,
  programCurrencyRefusal,
  programOfferRules,
} from "@piggy/creators";
import {
  type Creator,
  type CreatorChannel,
  type CreatorCode,
  codes,
  creators,
  type Database,
  type Deal,
  money,
  outreach,
  type ProgramOffer,
  type Project,
  posts,
  connections as stored,
  type Transaction,
} from "@piggy/db";
import { heldBy, standing } from "@piggy/earnings";
import { namesOf } from "./names.ts";

/** A refusal: one line of why, for the door to give the agent and the console to show. */
export interface Refusal {
  refused: string;
}

/** Who did something: an agent's id, or null for the owner. */
type By = string | null;

/** The project's creator program: made with the defaults the first time. */
export const programOf = (db: Database | Transaction, project: Pick<Project, "id" | "context">) =>
  creators.program(db, project.id, project.context.countries);

/**
 * **The program's offer as it stands:** its row once Piggy has asked
 * Apple for it, and what a code's wait is read against: the row's status,
 * or before it, why it waits (core's `offerWaitOf`).
 */
const offerStateOf = async (
  db: Database,
  projectId: string,
  program: ProgramSettings,
): Promise<{ row: ProgramOffer | undefined; readiness: CodeReadiness["offer"] }> => {
  const [row, connection] = await Promise.all([
    codes.offerOf(db, projectId),
    stored.get(db, projectId, "app-store-connect"),
  ]);
  const waits = offerWaitOf({
    enabled: program.enabled,
    appleSubscriptionId: program.appleSubscriptionId,
    appleConnected: connection?.status === "ok",
  });
  return {
    row,
    readiness: row ? { status: row.status } : { waits: waits ?? "the worker makes it next" },
  };
};

/**
 * **The program's offer, as the Program page shows it:** its state (waiting
 * and why, making, active, or failed with Apple's words), its reference
 * name, its free period and its plan. Once made it keeps its own terms; a
 * program whose plan or free period has changed since says so, since a new
 * offer is the owner's to make.
 */
export const offerView = async (db: Database, projectId: string, program: ProgramSettings) => {
  const { row, readiness } = await offerStateOf(db, projectId, program);
  return {
    status: "status" in readiness ? readiness.status : ("waiting" as const),
    waits: "waits" in readiness ? readiness.waits : null,
    referenceName: row?.referenceName ?? programOfferRules.referenceName,
    freePeriod: row?.freePeriod ?? program.freePeriod,
    plan: row?.product ?? program.appleSubscriptionId,
    error: row?.error ?? null,
    termsChanged:
      row !== undefined &&
      (row.freePeriod !== program.freePeriod || row.product !== program.appleSubscriptionId),
  };
};

/**
 * **The program's money:** the project's currency, the provider's
 * declaration, and why the program
 * can't run or pay, in a sentence: a currency without two minor digits,
 * or one its provider doesn't pay in. Null when it can.
 */
export const programMoney = (
  program: Pick<ProgramSettings, "payoutProvider">,
  project: Pick<Project, "context">,
): { currency: string; provider: PayoutDeclaration; refusal: string | null } => {
  const currency = currencyOf(project.context);
  const provider = payoutProviderOf(program).declaration;
  return {
    currency,
    provider,
    refusal: programCurrencyRefusal(currency) ?? payCurrencyRefusal(provider, currency),
  };
};

/** The program and its offer: what an agent needs to pitch, and the settings page. */
export const programView = async (db: Database, project: Pick<Project, "id" | "context">) => {
  const program = await programOf(db, project);
  return {
    program,
    offer: await offerView(db, project.id, program),
    ...programMoney(program, project),
  };
};

/** A code as a page shows it: its word, its state, and why it waits while it does. */
const codeView = (code: CreatorCode, { deal, word, offer }: CodeReadiness & { deal: Deal }) => ({
  id: code.id,
  word,
  status: code.status,
  waits: code.status === "waiting" ? codeWaitOf({ deal, word, offer }) : null,
  error: code.error,
});

/** A candidate, unless one of their handles is already a creator's in the project. */
export const addCreator = async (
  db: Database,
  project: Pick<Project, "id">,
  values: NewCreator,
  foundBy: By,
): Promise<{ creator: Creator } | Refusal> => {
  const already = await creators.byHandle(db, project.id, values.channels);
  if (already) return { refused: `already a creator here: ${already.name} (${already.id})` };
  return { creator: await creators.create(db, { ...values, projectId: project.id, foundBy }) };
};

/** A creator's own fields changed; never their stage, word or money. */
export const updateCreator = async (
  db: Database,
  project: Pick<Project, "id">,
  id: string,
  changes: CreatorUpdate,
): Promise<{ creator: Creator } | Refusal> => {
  const creator = await creators.update(db, project.id, id, changes);
  return creator ? { creator } : { refused: "no such creator in this project" };
};

/**
 * A stage move, held to core's table. Only a deal's approval moves a
 * creator into `active`, so no one asks for that move here.
 */
export const moveCreator = async (
  db: Database,
  project: Pick<Project, "id">,
  id: string,
  to: CreatorStage,
): Promise<{ creator: Creator } | Refusal> => {
  if (to === DEAL_STAGE) {
    return { refused: `only an approved deal moves a creator to ${creatorStages[to].title}` };
  }
  const found = await creators.get(db, project.id, id);
  if (!found) return { refused: "no such creator in this project" };
  const refused = moveRefusal(found.stage, to);
  if (refused !== null) return { refused };
  const creator = await creators.move(db, id, found.stage, to);
  return creator ? { creator } : { refused: `${found.name} moved meanwhile; read them again` };
};

export const noteCreator = async (
  db: Database,
  project: Pick<Project, "id">,
  id: string,
  body: string,
  by: By,
) => {
  const found = await creators.get(db, project.id, id);
  if (!found) return { refused: "no such creator in this project" };
  return { note: await creators.note(db, found.id, body, by) };
};

/** A measurement of a channel of one of the project's creators. */
export const measureChannel = async (
  db: Database,
  project: Pick<Project, "id">,
  channelId: string,
  measured: ChannelMeasurement,
  by: By,
) => {
  const channel = await creators.channel(db, project.id, channelId);
  if (!channel) return { refused: "no such channel in this project" };
  return { measurement: await creators.measure(db, channel.id, measured, by) };
};

/** A post of one of the project's creators, recorded with the Change it is. */
export const recordPost = async (
  db: Database,
  project: Pick<Project, "id">,
  values: NewPost,
  foundBy: By,
) => {
  const creator = await creators.get(db, project.id, values.creatorId);
  if (!creator) return { refused: "no such creator in this project" };
  return posts.record(db, project.id, { ...values, foundBy }, (post) => ({
    day: post.postedOn,
    kind: "post",
    title: `${creator.name}'s post`,
    note: post.url,
    ref: post.id,
  }));
};

/** A check of one of the project's posts; one without the disclosure holds the creator. */
export const checkPost = async (
  db: Database,
  project: Pick<Project, "id">,
  values: NewPostCheck,
  checkedBy: By,
) => {
  const found = await posts.get(db, project.id, values.postId);
  if (!found) return { refused: "no such post in this project" };
  return posts.check(db, found.creator.id, { ...values, checkedBy });
};

/** Each creator's channels, by creator. */
const byCreator = <T extends { creatorId: string }>(rows: readonly T[]) => {
  const grouped = new Map<string, T[]>();
  for (const row of rows) grouped.set(row.creatorId, [...(grouped.get(row.creatorId) ?? []), row]);
  return (id: string) => grouped.get(id) ?? [];
};

const channelView = ({ creatorId: _, projectId: __, ...channel }: CreatorChannel) => channel;

/**
 * A project's creators as the pipeline shows them: each with their
 * channels, who found them and when, their deal and code's status, and
 * their counts. Counts only, never a subscriber.
 */
export const creatorList = async (
  db: Database,
  project: Pick<Project, "id" | "context">,
  stages?: readonly CreatorStage[],
) => {
  const all = await creators.list(db, project.id, { stages });
  const ids = all.map((creator) => creator.id);
  const [channels, deals, counts, lines, names] = await Promise.all([
    creators.channels(db, ids),
    creators.deals(db, ids),
    money.counts(db, project.id, ids),
    money.lines(db, ids),
    namesOf(db),
  ]);
  const codesOf = new Map(
    (
      await codes.ofDeals(
        db,
        deals.map((deal) => deal.id),
      )
    ).map((code) => [code.dealId, code]),
  );
  const channelsOf = byCreator(channels);
  const latestDeal = new Map<string, Deal>();
  for (const deal of deals)
    if (!latestDeal.has(deal.creatorId)) latestDeal.set(deal.creatorId, deal);
  const countsOf = new Map(counts.map((row) => [row.creatorId, row]));
  const earnedOf = earnedBy(lines);
  return all.map((creator) => {
    const deal = latestDeal.get(creator.id) ?? null;
    const code = deal ? (codesOf.get(deal.id) ?? null) : null;
    return {
      ...creator,
      foundByAgent: names.agent(creator.foundBy),
      channels: channelsOf(creator.id).map(channelView),
      deal,
      code: code && { id: code.id, status: code.status },
      counts: {
        redemptions: countsOf.get(creator.id)?.redemptions ?? 0,
        trials: countsOf.get(creator.id)?.trials ?? 0,
        paying: countsOf.get(creator.id)?.paying ?? 0,
        earnedCents: earnedOf(creator.id),
        currency: currencyOf(project.context),
      },
    };
  });
};

/** Each creator's earned cents. */
const earnedBy = (lines: readonly { creatorId: string; amountCents: number }[]) => {
  const sums = new Map<string, number>();
  for (const line of lines)
    sums.set(line.creatorId, (sums.get(line.creatorId) ?? 0) + line.amountCents);
  return (id: string) => sums.get(id) ?? 0;
};

/**
 * One creator, all of it: their channels and each measurement, notes,
 * deals, the latest deal's code and its state, posts and their checks,
 * holds, their threads with Piggy's mailbox, and the money (counts, where each cent stands, every line with its
 * event). Counts only, never a subscriber.
 */
export const creatorPage = async (
  db: Database,
  project: Pick<Project, "id" | "context">,
  id: string,
  now = new Date(),
) => {
  const creator = await creators.get(db, project.id, id);
  if (!creator) return undefined;
  const [channels, notes, deals, postRows, openHolds, lines, counts, program, names, threads] =
    await Promise.all([
      creators.channels(db, [id]),
      creators.notes(db, id),
      creators.deals(db, [id]),
      posts.ofCreators(db, [id]),
      posts.holds(db, [id]),
      money.lines(db, [id]),
      money.counts(db, project.id, [id]),
      programOf(db, project),
      namesOf(db),
      outreach.threads(db, { creatorIds: [id] }),
    ]);
  const [measured, checks, dealCodes, offer] = await Promise.all([
    creators.measurements(
      db,
      channels.map((channel) => channel.id),
    ),
    posts.checks(
      db,
      postRows.map((post) => post.id),
    ),
    codes.ofDeals(
      db,
      deals.map((deal) => deal.id),
    ),
    offerStateOf(db, project.id, program).then((state) => state.readiness),
  ]);
  const deal = deals[0] ?? null;
  const code = dealCodes.find((row) => row.dealId === deal?.id);
  // Written by an agent, or else by the owner, named as their user row is.
  const who = (agentId: string | null) => names.agent(agentId)?.title ?? names.owner;
  return {
    creator: { ...creator, foundByName: who(creator.foundBy) },
    channels: channels.map((channel) => ({
      ...channelView(channel),
      measurements: measured.filter((m) => m.channelId === channel.id),
    })),
    notes: notes.map((note) => ({ ...note, by: who(note.writtenBy) })),
    deal,
    deals,
    code: code && deal ? codeView(code, { deal, word: creator.word, offer }) : null,
    posts: postRows.map((post) => ({
      ...post,
      checks: checks
        .filter((check) => check.postId === post.id)
        .map((check) => ({
          ...check,
          by: who(check.checkedBy),
        })),
    })),
    holds: openHolds,
    ...programMoney(program, project),
    threads: threads.map(({ thread, last }) => ({ ...thread, last })),
    money: {
      counts: {
        redemptions: counts[0]?.redemptions ?? 0,
        trials: counts[0]?.trials ?? 0,
        paying: counts[0]?.paying ?? 0,
      },
      standing: standing(lines, { asOf: now, held: heldBy(openHolds) }),
      holdDays: program.holdDays,
      lines: lines.map(({ payoutId, creatorId: _, ...line }) => ({
        ...line,
        paid: payoutId !== null,
      })),
    },
    today: dayOf(now),
  };
};

/**
 * **The owner's Retry:** a failed code waits again, and the program's failed
 * offer is made again; the worker reads what Apple has and makes the
 * rest. Nothing else moves by hand: a code ends only with its deal.
 */
export const retry = {
  code: async (db: Database, code: CreatorCode) =>
    (await codes.advance(db, code.id, ["failed"], { status: "waiting", error: null })) ?? {
      refused: `the code is ${code.status}; only a failed code is retried`,
    },
  offer: async (db: Database, projectId: string) =>
    (await codes.advanceOffer(db, projectId, ["failed"], { status: "making", error: null })) ?? {
      refused: "only a failed offer is retried",
    },
};
