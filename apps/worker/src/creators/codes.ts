import type { OfferCodes } from "@piggy/connector-app-store-connect";
import { type Log, territoryOf } from "@piggy/core";
import {
  codeWaitOf,
  endedCodeNote,
  nextWord,
  offerWaitOf,
  type ProgramSettings,
  programOfferRules,
  type Word,
} from "@piggy/creators";
import {
  type CreatorCode,
  codes,
  connections,
  creators,
  type Database,
  type ProgramOffer,
  projects,
} from "@piggy/db";
import { describeError } from "@piggy/secrets";

/** What the program's offer and the creators' codes ask of Apple: the offer-code client, or a test's fake. */
export type CreatorApple = Pick<
  OfferCodes,
  "offers" | "createOffer" | "customCodes" | "createCustomCode" | "deactivateCustomCode"
>;

export interface CodeDeps {
  db: Database;
  /** The project's Apple client, opened from its App Store Connect connection. */
  appleFor: (projectId: string, signal: AbortSignal) => Promise<CreatorApple>;
  log: Log;
}

/**
 * What a project needs before Apple is asked anything for it (core's
 * `offerWaitOf`): its program on, a plan picked, and its App Store Connect
 * connection checked `ok`. Until then the offer and the codes wait.
 */
const readiness = async (
  db: Database,
  projectId: string,
): Promise<{ program: ProgramSettings; product: string } | { waits: string }> => {
  const project = await projects.byId(db, projectId);
  if (!project) return { waits: "no such project" };
  const program = await creators.program(db, projectId, project.context.countries);
  const connection = await connections.get(db, projectId, "app-store-connect");
  const { appleSubscriptionId: product } = program;
  const waits = offerWaitOf({
    enabled: program.enabled,
    appleSubscriptionId: product,
    appleConnected: connection?.status === "ok",
  });
  // offerWaitOf has no wait only with a plan picked; the second test says so to the compiler.
  if (waits !== null || product === null) return { waits: waits ?? "no plan is picked" };
  return { program, product };
};

/**
 * **The program's offer, made once**, reading Apple first so
 * a retry makes nothing twice: begun with the program's plan and free
 * period, named `partners`, for new customers, replacing the plan's
 * introductory offer, in the program's territories. It keeps the terms it
 * was begun with; Piggy never switches it off. A refusal leaves it
 * `failed` with Apple's words, and the owner retries it.
 */
const makeOffer = async (
  { db, log }: Pick<CodeDeps, "db" | "log">,
  apple: CreatorApple,
  { projectId, program, product }: { projectId: string; program: ProgramSettings; product: string },
): Promise<ProgramOffer> => {
  const begun = await codes.beginOffer(db, {
    projectId,
    product,
    freePeriod: program.freePeriod,
    referenceName: programOfferRules.referenceName,
  });
  if (begun.status !== "making") return begun;
  try {
    const made =
      (await apple.offers(begun.product)).find((o) => o.active && o.name === begun.referenceName) ??
      (await apple.createOffer({
        subscriptionId: begun.product,
        name: begun.referenceName,
        customerEligibilities: programOfferRules.customerEligibilities,
        offerEligibility: programOfferRules.offerEligibility,
        duration: begun.freePeriod,
        numberOfPeriods: 1,
        offerMode: "FREE_TRIAL",
        territories: program.territories.map(territoryOf),
      }));
    log("offer made", { projectId, name: begun.referenceName });
    return (
      (await codes.advanceOffer(db, projectId, ["making"], {
        status: "active",
        appleOfferId: made.id,
        error: null,
      })) ?? begun
    );
  } catch (error) {
    const reason = describeError(error);
    log("offer failed", { projectId, error: reason });
    return (
      (await codes.advanceOffer(db, projectId, ["making"], { status: "failed", error: reason })) ??
      begun
    );
  }
};

/**
 * **Making one creator's code** inside the program's offer,
 * reading Apple's codes first so a retry makes nothing twice: the
 * creator's word, upper-case, with no expiry and no cap below Apple's own.
 * Its id is kept as soon as it is known; then the code is active, and the
 * deal with it. A code whose deal ended while it was made is switched off
 * at once.
 */
const makeCode = async (db: Database, apple: CreatorApple, code: CreatorCode, offerId: string) => {
  const found = await codes.dealAndCreatorOf(db, code.id);
  if (!found?.creator.word) throw new Error("the code's deal or its creator's word is gone");
  const word = found.creator.word;
  const made =
    (await apple.customCodes(offerId)).find((made) => made.customCode === word) ??
    (await apple.createCustomCode({
      offerId,
      customCode: word,
      numberOfCodes: programOfferRules.codeRedemptions,
    }));
  if (!(await codes.advance(db, code.id, ["making"], { appleCodeId: made.id }))) {
    await apple.deactivateCustomCode(made.id);
    throw new Error("the code was ended while it was made");
  }
  await codes.advance(db, code.id, ["making"], { status: "active", error: null });
  await creators.activateDeal(db, found.deal.id);
};

/**
 * **`codes.make`:** a project's offer, then its codes, oldest first. One
 * left `making` (a failure midway, or the worker stopped) is resumed
 * first. A waiting one whose deal or offer still keeps it (core's
 * `codeWaitOf`: unsigned, ended, the offer not active) stays waiting. A
 * refusal leaves the code `failed` with Apple's words, and the owner retries
 * it.
 */
export const makeCodes =
  ({ db, appleFor, log }: CodeDeps) =>
  async ({ projectId }: { projectId: string }): Promise<void> => {
    const ready = await readiness(db, projectId);
    if ("waits" in ready) return log("codes wait", { projectId, reason: ready.waits });
    const apple = await appleFor(projectId, AbortSignal.timeout(10 * 60_000));
    const offer = await makeOffer({ db, log }, apple, { projectId, ...ready });
    const line = await codes.inStatus(db, projectId, ["making", "waiting"]);
    const making = [...line].sort(
      (a, b) => Number(b.status === "making") - Number(a.status === "making"),
    );
    for (const code of making) {
      if (code.status === "waiting") {
        const found = await codes.dealAndCreatorOf(db, code.id);
        const waits = found
          ? codeWaitOf({
              deal: found.deal,
              word: found.creator.word,
              offer: { status: offer.status },
            })
          : "its deal is gone";
        if (waits !== null) {
          log("code waits", { projectId, codeId: code.id, reason: waits });
          continue;
        }
        if (!(await codes.advance(db, code.id, ["waiting"], { status: "making" }))) continue;
      }
      try {
        if (offer.appleOfferId === null) throw new Error("the program's offer has no Apple id");
        await makeCode(db, apple, code, offer.appleOfferId);
        log("code made", { projectId, codeId: code.id });
      } catch (error) {
        const reason = describeError(error);
        await codes.advance(db, code.id, ["making"], { status: "failed", error: reason });
        log("code failed", { projectId, codeId: code.id, error: reason });
      }
    }
  };

/**
 * **A code whose deal has ended, ended whatever its status:** one Apple
 * never made, here; one Apple has, or may be making, by the sweep's
 * switching off. Nothing outside is asked.
 */
const endForDeal = async (db: Database, code: CreatorCode) => {
  await codes.advance(db, code.id, ["waiting", "failed"], { status: "ended" });
  await codes.advance(db, code.id, ["active", "making"], { status: "deactivating" });
};

/**
 * Switches a code off at Apple and ends it in Piggy, and says so in the
 * creator's notes: Apple never lets a word be used again, so one who
 * returns gets a new word (MAYA2), as a new deal.
 */
const endOne = async (
  db: Database,
  apple: CreatorApple,
  code: CreatorCode,
  taken: ReadonlySet<string>,
) => {
  if (code.appleCodeId !== null) await apple.deactivateCustomCode(code.appleCodeId);
  if (!(await codes.advance(db, code.id, ["deactivating"], { status: "ended" }))) return;
  const found = await codes.dealAndCreatorOf(db, code.id);
  if (!found?.creator.word) return;
  const word = found.creator.word as Word;
  const next = nextWord(word, (candidate) => taken.has(candidate));
  await creators.note(db, found.creator.id, endedCodeNote(found.creator.name, word, next), null);
};

/**
 * **`codes.sweep`, daily, or at once when the owner ends a deal:** each code
 * whose deal has ended is ended, whatever its status, and each one Apple
 * holds is switched off there. A code ends only with its deal: a move into
 * a closed stage, or the owner's End deal. The creator's subscribers keep
 * earning for their window; only new redemptions stop.
 */
export const sweepCodes =
  ({ db, appleFor, log }: CodeDeps) =>
  async ({ projectId }: { projectId?: string }): Promise<void> => {
    const projectIds =
      projectId === undefined
        ? [
            ...new Set([
              ...(await codes.projectsWith(db, ["deactivating"])),
              ...(await codes.projectsWithEndedDeals(db)),
            ]),
          ]
        : [projectId];
    for (const id of projectIds) {
      for (const code of await codes.ofEndedDeals(db, id)) {
        await endForDeal(db, code);
        log("code ended with its deal", { projectId: id, codeId: code.id });
      }
      const ending = await codes.inStatus(db, id, ["deactivating"]);
      if (ending.length === 0) continue;
      const ready = await readiness(db, id);
      if ("waits" in ready) {
        log("codes wait", { projectId: id, reason: ready.waits });
        continue;
      }
      const apple = await appleFor(id, AbortSignal.timeout(10 * 60_000));
      const taken = new Set((await creators.words(db, id)).map((row) => row.word));
      for (const code of ending) {
        try {
          await endOne(db, apple, code, taken);
          log("code ended", { projectId: id, codeId: code.id });
        } catch (error) {
          // It stays deactivating, and the next sweep tries again.
          log("code not ended", { projectId: id, codeId: code.id, error: describeError(error) });
        }
      }
    }
  };
