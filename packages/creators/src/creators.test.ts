import { describe, expect, it } from "vitest";
import {
  type CreatorStage,
  canMove,
  codeWaitOf,
  creatorStageKeys,
  DealPayload,
  defaultProgram,
  linkHostsOf,
  menuRefusal,
  moveRefusal,
  nextWord,
  offerWaitOf,
  ProgramSettings,
  ProgramUpdate,
  programSettingKeys,
  programSettings,
  Word,
  wordChoice,
  wordsFrom,
} from "./creators.ts";

/** The moves the stage table allows; every other pair is refused. */
const allowed: Record<CreatorStage, CreatorStage[]> = {
  candidate: ["contacted", "not_a_fit", "declined", "opted_out"],
  contacted: ["replied", "declined", "opted_out"],
  replied: ["agreed", "declined", "opted_out"],
  agreed: ["active", "declined", "opted_out"],
  active: ["paused", "ended", "declined", "opted_out"],
  paused: ["active", "ended", "declined", "opted_out"],
  ended: [],
  declined: [],
  opted_out: [],
  not_a_fit: [],
};

describe("the stage table", () => {
  it("allows exactly the table's moves, and refuses every other", () => {
    for (const from of creatorStageKeys) {
      for (const to of creatorStageKeys) {
        expect([from, to, canMove(from, to)]).toEqual([from, to, allowed[from].includes(to)]);
      }
    }
  });

  it("says why a move is refused, and where the stage may go", () => {
    expect(moveRefusal("candidate", "agreed")).toBe(
      "a creator in Candidate can't move to Agreed; from Candidate: Contacted, Not a fit, Declined, Opted out",
    );
    expect(moveRefusal("ended", "active")).toBe(
      "a creator in Ended can't move to Active; from Ended: nowhere",
    );
    expect(moveRefusal("replied", "agreed")).toBeNull();
  });
});

describe("the word", () => {
  it("is upper-case letters and digits, at most 20", () => {
    expect(Word.parse("maya")).toBe("MAYA");
    expect(Word.parse(" Luna2 ")).toBe("LUNA2");
    expect(Word.safeParse("MAYA-1").success).toBe(false);
    expect(Word.safeParse("ÉLODIE").success).toBe(false);
    expect(Word.safeParse("A".repeat(20)).success).toBe(true);
    expect(Word.safeParse("A".repeat(21)).success).toBe(false);
    expect(Word.safeParse("").success).toBe(false);
  });

  it("is made from a name: its letters and digits, then numbered, always within 20", () => {
    const first = (name: string, n: number) => {
      const out: string[] = [];
      for (const word of wordsFrom(name)) {
        out.push(word);
        if (out.length === n) break;
      }
      return out;
    };
    expect(first("Maya Lin", 3)).toEqual(["MAYALIN", "MAYALIN2", "MAYALIN3"]);
    expect(first("Élodie B.", 1)).toEqual(["ELODIEB"]);
    expect(first("@@@", 2)).toEqual(["CREATOR", "CREATOR2"]);
    const long = first("Bartholomew Fitzgerald-Smythe", 12);
    expect(long[0]).toBe("BARTHOLOMEWFITZGERAL");
    expect(long[11]).toBe("BARTHOLOMEWFITZGER12");
    for (const word of long) expect(Word.safeParse(word).success).toBe(true);
  });

  it("gives a returning creator the next word no one has: Apple never takes one twice", () => {
    expect(nextWord("MAYA", () => false)).toBe("MAYA2");
    expect(nextWord("MAYA", (word) => word === "MAYA2")).toBe("MAYA3");
  });
});

describe("the program's offer and the creators' codes", () => {
  const offerReady = { enabled: true, appleSubscriptionId: "6740000001", appleConnected: true };
  const signed = { acceptedAt: new Date("2026-10-31T00:00:00Z"), status: "approved" as const };
  const ready = (more: Partial<Parameters<typeof codeWaitOf>[0]> = {}) => ({
    deal: signed,
    word: "MAYA",
    offer: { status: "active" as const },
    ...more,
  });

  it("makes the offer once the program is on, a plan is picked and Apple is connected", () => {
    expect(offerWaitOf(offerReady)).toBeNull();
    expect(offerWaitOf({ ...offerReady, enabled: false })).toBe("the creator program is off");
    expect(offerWaitOf({ ...offerReady, appleSubscriptionId: null })).toBe("no plan is picked");
    expect(offerWaitOf({ ...offerReady, appleConnected: false })).toBe(
      "App Store Connect's connection isn't checked ok",
    );
  });

  it("makes a code once the deal is signed and running, the word chosen and the offer active, and says why it waits", () => {
    expect(codeWaitOf(ready())).toBeNull();
    expect(codeWaitOf(ready({ deal: { ...signed, acceptedAt: null } }))).toBe(
      "the deal isn't signed yet",
    );
    expect(codeWaitOf(ready({ word: null }))).toBe("waiting for the creator to choose a code");
    expect(codeWaitOf(ready({ deal: { ...signed, status: "ended" } }))).toBe("the deal has ended");
    expect(codeWaitOf(ready({ offer: { waits: "no plan is picked" } }))).toBe("no plan is picked");
    expect(codeWaitOf(ready({ offer: { status: "making" } }))).toBe(
      "the program's offer is being made",
    );
    expect(codeWaitOf(ready({ offer: { status: "failed" } }))).toMatch(/failed/);
  });

  it("lets a creator choose a word of the right shape no one has ever had", async () => {
    const taken = (word: string) => word === "LUNA";
    expect(await wordChoice(" maya ", taken)).toEqual({ word: "MAYA" });
    expect(await wordChoice("LUNA", taken)).toEqual({ problem: "taken" });
    for (const bad of ["", "MAYA-1", "A".repeat(21), "ma ya"]) {
      expect(await wordChoice(bad, taken)).toEqual({ problem: "shape" });
    }
  });
});

describe("the program", () => {
  const program = defaultProgram(["us", "au", "nz"]);

  it("is made with the program's defaults, its territories the project's countries", () => {
    expect(program).toEqual({
      enabled: false,
      shareBps: 5000,
      windowMonths: 12,
      freePeriod: "ONE_MONTH",
      appleSubscriptionId: null,
      androidOfferTag: null,
      feeMenuCents: [5000, 10000, 20000],
      holdDays: 45,
      minimumCents: 2500,
      payday: 15,
      refundGraceDays: 60,
      territories: ["us", "au", "nz"],
      payoutProvider: "mercury",
      taxThresholdCents: null,
      checkLagDays: 35,
      checkThresholdBps: 1000,
      outreachDailyCap: 30,
      outreachRamp: [
        { fromDay: 0, cap: 5 },
        { fromDay: 7, cap: 10 },
        { fromDay: 14, cap: 15 },
        { fromDay: 21, cap: 20 },
        { fromDay: 28, cap: 30 },
      ],
      outreachWindow: { days: ["mon", "tue", "wed", "thu", "fri"], from: 9, until: 17 },
      followUpDays: [4, 7],
      maxFollowUps: 2,
      pitchReviews: 20,
      goHost: null,
      creatorsHost: null,
      androidPackage: null,
      agreementVersion: null,
      outreachLinkHosts: [],
    });
  });

  it("has a title and a line for every setting", () => {
    for (const key of programSettingKeys) {
      expect(programSettings[key].title.length).toBeGreaterThan(0);
      expect(programSettings[key].line.length).toBeGreaterThan(0);
    }
  });

  it("refuses a free period past 90 days", () => {
    expect(ProgramSettings.safeParse({ ...program, freePeriod: "SIX_MONTHS" }).success).toBe(false);
  });

  it("refuses a ramp that doesn't start at day 0 or go up, a window that closes before it opens, and a link that isn't a host", () => {
    const accepted = (changes: Partial<typeof program>) =>
      ProgramSettings.safeParse({ ...program, ...changes }).success;
    expect(accepted({ outreachRamp: [{ fromDay: 7, cap: 10 }] })).toBe(false);
    expect(
      accepted({
        outreachRamp: [
          { fromDay: 0, cap: 5 },
          { fromDay: 0, cap: 10 },
        ],
      }),
    ).toBe(false);
    expect(accepted({ outreachWindow: { days: ["mon"], from: 17, until: 9 } })).toBe(false);
    expect(accepted({ outreachLinkHosts: ["https://example.com/"] })).toBe(false);
    expect(
      ProgramSettings.parse({ ...program, outreachLinkHosts: [" Example.com "] }).outreachLinkHosts,
    ).toEqual(["example.com"]);
  });

  describe("its menu", () => {
    const deal = DealPayload.parse({
      creatorId: "8c1f5c3e-5c55-4c3b-9a8e-0b3f1d2a4e10",
      creatorName: "Maya",
      shareBps: 5000,
      windowMonths: 12,
      freePeriod: "ONE_MONTH",
      feeCents: null,
    });

    it("takes the program's own numbers, with no fee or one of the menu's", () => {
      expect(menuRefusal(program, deal)).toBeNull();
      for (const feeCents of [5000, 10000, 20000]) {
        expect(menuRefusal(program, { ...deal, feeCents })).toBeNull();
      }
    });

    it("refuses anything else, naming what is off and giving the menu", () => {
      const menu =
        "the menu: share 5000 bps, window 12 months, free period ONE_MONTH, fee none or one of 5000, 10000, 20000 cents";
      expect(menuRefusal(program, { ...deal, feeCents: 7500 })).toBe(
        `not on the program's menu: fee 7500 cents; ${menu}`,
      );
      expect(
        menuRefusal(program, {
          ...deal,
          shareBps: 7500,
          windowMonths: 24,
          freePeriod: "TWO_MONTHS",
        }),
      ).toBe(
        `not on the program's menu: share 7500 bps, window 24 months, free period TWO_MONTHS; ${menu}`,
      );
      expect(menuRefusal({ ...program, feeMenuCents: [] }, { ...deal, feeCents: 5000 })).toBe(
        "not on the program's menu: fee 5000 cents; the menu: share 5000 bps, window 12 months, free period ONE_MONTH, fee none or one of (no fees) cents",
      );
    });

    it("checks the payload's shape before the menu", () => {
      expect(DealPayload.safeParse({ ...deal, shareBps: 0 }).success).toBe(false);
      expect(DealPayload.safeParse({ ...deal, feeCents: -1 }).success).toBe(false);
      // The creator chooses the word: a deal carries none.
      expect("word" in DealPayload.parse({ ...deal, word: "MAYA" })).toBe(false);
    });
  });
});

describe("the portal's settings", () => {
  it("take a host with or without a port, and add both hosts to the links a message may carry", () => {
    expect(ProgramUpdate.parse({ goHost: " Go.Example.com " }).goHost).toBe("go.example.com");
    expect(ProgramUpdate.parse({ creatorsHost: "127.0.0.1:4541" }).creatorsHost).toBe(
      "127.0.0.1:4541",
    );
    expect(ProgramUpdate.safeParse({ goHost: "https://go.example.com" }).success).toBe(false);
    expect(ProgramUpdate.safeParse({ androidPackage: "tidewise" }).success).toBe(false);
    expect(ProgramUpdate.parse({ androidPackage: "com.example.tidewise" }).androidPackage).toBe(
      "com.example.tidewise",
    );
    expect(
      linkHostsOf({
        outreachLinkHosts: ["example.com"],
        goHost: "go.example.com",
        creatorsHost: "localhost:4541",
      }),
    ).toEqual(["example.com", "go.example.com", "localhost"]);
  });
});
