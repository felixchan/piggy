import type { MetricKey } from "@piggy/core";
import type { FactLike } from "@piggy/metrics";
import { describe, expect, it } from "vitest";
import { linkCounts } from "./counts.ts";
import { CampaignToken } from "./link.ts";
import { campaignToken } from "./token.ts";
import { appStoreLink } from "./url.ts";

describe("campaignToken", () => {
  it("is the channel's word, then the name's", () => {
    expect(campaignToken("city-page", "Sydney", [])).toBe("city-sydney");
    expect(campaignToken("video", "UV myth #1", [])).toBe("video-uv-myth-1");
    expect(campaignToken("site", "The site's button", [])).toBe("site-the-site-s-button");
    expect(campaignToken("story", "  Zürich — Île de la Cité ", [])).toBe(
      "story-zurich-ile-de-la-cite",
    );
    // A name with no letters it can keep: the channel's word alone.
    expect(campaignToken("post", "東京", [])).toBe("post");
  });

  it("is cut to Apple's 30 characters, never ending on a hyphen", () => {
    const token = campaignToken("city-page", "Melbourne and the Mornington Peninsula", []);
    expect(token).toBe("city-melbourne-and-the-morning");
    expect(token).toHaveLength(30);
    // The 30th character would be a hyphen: it is dropped.
    expect(campaignToken("video", "Sunscreen myths and the truth", [])).toBe(
      "video-sunscreen-myths-and-the",
    );
  });

  it("takes a counter when the token is taken, cutting further to fit it", () => {
    expect(campaignToken("city-page", "Sydney", ["city-sydney"])).toBe("city-sydney-2");
    expect(campaignToken("city-page", "Sydney", ["city-sydney", "city-sydney-2"])).toBe(
      "city-sydney-3",
    );
    const long = "Melbourne and the Mornington Peninsula";
    const first = campaignToken("city-page", long, []);
    const second = campaignToken("city-page", long, [first]);
    expect(second).toBe("city-melbourne-and-the-morni-2");
    expect(second).toHaveLength(30);
    // Two digits of counter take one more letter.
    const taken = [
      first,
      ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `city-melbourne-and-the-morni-${n}`),
    ];
    expect(campaignToken("city-page", long, taken)).toBe("city-melbourne-and-the-morn-10");
  });

  it("is always a token Piggy's rule accepts", () => {
    const names = ["Sydney", "UV myth 1", "!!!", "a".repeat(80), "Gold Coast – Surfers' Paradise"];
    for (const name of names) {
      expect(CampaignToken.safeParse(campaignToken("other", name, [])).success, name).toBe(true);
    }
  });
});

describe("appStoreLink", () => {
  it("is Apple's campaign link once the app id and the provider token are known", () => {
    expect(appStoreLink("6450000000", "118000000", "city-sydney")).toEqual({
      url: "https://apps.apple.com/app/apple-store/id6450000000?pt=118000000&ct=city-sydney&mt=8",
      missing: [],
    });
  });

  it("leaves out what is still missing, and names it", () => {
    expect(appStoreLink("6450000000", undefined, "city-sydney")).toEqual({
      url: "https://apps.apple.com/app/apple-store/id6450000000?ct=city-sydney&mt=8",
      missing: ["providerToken"],
    });
    expect(appStoreLink(undefined, undefined, "video-uv-myth-1")).toEqual({
      url: "https://apps.apple.com/app/apple-store/id?ct=video-uv-myth-1&mt=8",
      missing: ["appId", "providerToken"],
    });
  });
});

describe("linkCounts", () => {
  const fact = (
    metric: MetricKey,
    day: string,
    campaign: string,
    country: string,
    value: number,
  ): FactLike => ({ metric, day, dims: { campaign, country }, value });
  const facts: FactLike[] = [
    fact("store.campaign_page_views", "2026-10-01", "city-sydney", "au", 40),
    fact("store.campaign_page_views", "2026-10-02", "city-sydney", "au", 25),
    fact("store.campaign_page_views", "2026-10-02", "city-sydney", "nz", 5),
    fact("store.campaign_downloads", "2026-10-01", "city-sydney", "au", 14),
    fact("store.campaign_downloads", "2026-10-02", "city-sydney", "nz", 7),
    fact("store.campaign_page_views", "2026-10-01", "video-uv-myth-1", "us", 12),
    // A total that was never a campaign's: not counted.
    { metric: "store.page_views", day: "2026-10-01", dims: { country: "au" }, value: 900 },
  ];

  it("adds up each campaign's page views and first-time downloads, with the rate between", () => {
    expect(linkCounts(facts, ["city-sydney"])).toEqual([
      {
        campaign: "city-sydney",
        pageViews: 70,
        firstTimeDownloads: 21,
        rate: { numerator: 21, denominator: 70, value: 0.3, tooFew: false },
      },
    ]);
  });

  it("knows nothing the store didn't report: unknown, never zero", () => {
    expect(linkCounts(facts, ["video-uv-myth-1", "site"])).toEqual([
      { campaign: "video-uv-myth-1", pageViews: 12, firstTimeDownloads: null, rate: null },
      { campaign: "site", pageViews: null, firstTimeDownloads: null, rate: null },
    ]);
  });
});
