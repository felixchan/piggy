import { mercuryPayouts } from "@piggy/connector-mercury";
import {
  defaultProgram,
  inviteStatuses,
  payoutStatuses,
  programSettingKeys,
} from "@piggy/creators";
import { describe, expect, it } from "vitest";
import {
  cents,
  channelLine,
  drift,
  inviteBadges,
  payoutBadge,
  payoutBadges,
  percent,
  pipelineStages,
  settingText,
  share,
} from "./creators.ts";

describe("the creators' words", () => {
  it("writes money from integer cents, and shares from basis points", () => {
    expect(cents(1234, "USD")).toBe("$12.34");
    expect(cents(-340, "USD")).toBe("-$3.40");
    expect(cents(0, "USD")).toBe("$0.00");
    expect(cents(1234, "EUR")).toBe("€12.34");
    expect(share(5000)).toBe("50%");
    expect(share(1250)).toBe("12.5%");
    expect(percent(0.058)).toBe("5.8%");
    expect(percent(null)).toBe("–");
  });

  it("orders the pipeline's stages open first, as the table does", () => {
    expect(pipelineStages).toEqual([
      "candidate",
      "contacted",
      "replied",
      "agreed",
      "active",
      "paused",
      "ended",
      "declined",
      "opted_out",
      "not_a_fit",
    ]);
  });

  it("says a channel in a line", () => {
    expect(channelLine({ platform: "tiktok", handle: "maya.sun", followers: 41200 })).toBe(
      "TikTok @maya.sun · 41,200",
    );
    expect(channelLine({ platform: "x", handle: "luna", followers: null })).toBe("X @luna");
  });

  it("shows every setting of the program", () => {
    const program = defaultProgram(["us", "au", "nz"]);
    const shown = programSettingKeys.map((key) =>
      (settingText[key] as (value: unknown, money: unknown) => string)(program[key], {
        currency: "USD",
        provider: mercuryPayouts.declaration,
      }),
    );
    expect(shown).toEqual([
      "Off",
      "50%",
      "12 months",
      "1 month",
      "None picked",
      "None",
      "$50.00, $100.00, $200.00",
      "45 days",
      "$25.00",
      "The 15th of each month",
      "60 days",
      "US, AU, NZ",
      "Mercury",
      "$2,000.00, Mercury's",
      "35 days",
      "10%",
      "30 a day",
      "5 from day 0, 10 from day 7, 15 from day 14, 20 from day 21, 30 from day 28",
      "9:00–17:00, Mon–Fri, the recipient's time",
      "4 days, then 7 days",
      "2 at most",
      "The next 20",
      "None: no code pages",
      "None: no invitations",
      "None: Android phones see the word",
      "None: no deal can be signed",
      "None",
    ]);
  });

  it("says a drift as a signed percent, and none as a dash", () => {
    expect(drift(2500)).toBe("+25.0%");
    expect(drift(-2857.14)).toBe("−28.6%");
    expect(drift(0)).toBe("0.0%");
    expect(drift(null)).toBe("–");
  });

  it("badges every payout status and every invite status", () => {
    expect(Object.keys(payoutBadges)).toEqual(payoutStatuses);
    expect(Object.keys(inviteBadges)).toEqual([...inviteStatuses]);
    expect(payoutBadge("awaiting_approval", mercuryPayouts.declaration).label).toBe(
      "Awaiting Mercury's approval",
    );
  });
});
