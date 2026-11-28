import { describe, expect, it } from "vitest";
import { CampaignToken, LinkPatch, linkChannels, NewLink } from "./link.ts";

describe("a campaign token", () => {
  it("is lowercase letters, digits and single hyphens, at most 30", () => {
    for (const token of ["city-sydney", "video-uv-myth-1", "site", "a".repeat(30)]) {
      expect(CampaignToken.safeParse(token).success, token).toBe(true);
    }
    for (const token of ["City-Sydney", "city--sydney", "-city", "city-", "a".repeat(31), ""]) {
      expect(CampaignToken.safeParse(token).success, token).toBe(false);
    }
  });

  it("can begin with every channel's word", () => {
    for (const { prefix } of Object.values(linkChannels)) {
      expect(CampaignToken.safeParse(prefix).success, prefix).toBe(true);
    }
  });
});

describe("a link's bodies", () => {
  it("take a channel from the table and a name; a patch can't name a token", () => {
    expect(NewLink.parse({ channel: "city-page", name: " Sydney " })).toEqual({
      channel: "city-page",
      name: "Sydney",
      note: "",
    });
    expect(NewLink.safeParse({ channel: "billboard", name: "Sydney" }).success).toBe(false);
    expect(LinkPatch.parse({ name: "Sydney CBD", campaign: "city-cbd" })).toEqual({
      name: "Sydney CBD",
    });
    expect(LinkPatch.safeParse({ campaign: "city-cbd" }).success).toBe(false);
  });
});
