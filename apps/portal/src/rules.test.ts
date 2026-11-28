import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { portalTokenNames, Theme, themeFromCss } from "@piggy/core";
import { programSettings } from "@piggy/creators";
import { describe, expect, it } from "vitest";
import { agreementFields, filled, signRefusal } from "./agreement.ts";
import { deviceOf } from "./device.ts";
import { docOf, portalFiles } from "./files.ts";
import { limitKey, limits, over, windowOf } from "./limits.ts";
import { playUrl, redeemUrl, referrerOf } from "./links.ts";
import { termsLines, termsRows } from "./terms.ts";

/** User agents as each browser sends them (Safari, Chrome, and the TikTok and Instagram apps' own). */
const agents = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  ipad: "Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1",
  iphoneTiktok:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.5.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.29.98 (iPhone15,2; iOS 18_1; en_US; en; scale=3.00; 1179x2556; 642156373)",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
  androidTiktok:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36 trill_370504 JsSdk/1.0 NetType/WIFI Channel/googleplay AppName/musical_ly app_version/37.5.4 ByteLocale/en",
  androidInstagram:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36 Instagram 350.0.0.43.95 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 8; shiba; shiba; en_US; 641123490)",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  windowsChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
};

describe("the device, from the user agent", () => {
  it("knows an iPhone and an iPad, in Safari and in TikTok's and Instagram's own browsers", () => {
    for (const ua of [
      agents.iphoneSafari,
      agents.ipad,
      agents.iphoneTiktok,
      agents.iphoneInstagram,
    ]) {
      expect(deviceOf(ua)).toBe("ios");
    }
  });

  it("knows an Android phone, in Chrome and in TikTok's and Instagram's own browsers", () => {
    for (const ua of [agents.androidChrome, agents.androidTiktok, agents.androidInstagram]) {
      expect(deviceOf(ua)).toBe("android");
    }
  });

  it("takes anything else for a computer, an iPad asking for the desktop site among them", () => {
    expect(deviceOf(agents.macSafari)).toBe("computer");
    expect(deviceOf(agents.windowsChrome)).toBe("computer");
    expect(deviceOf(null)).toBe("computer");
  });
});

describe("the stores' links", () => {
  it("opens Apple's redeem screen with the code", () => {
    expect(redeemUrl("6450000000", "F9K2M7Q4X1R8T3W6Z0")).toBe(
      "https://apps.apple.com/redeem?ctx=offercodes&id=6450000000&code=F9K2M7Q4X1R8T3W6Z0",
    );
  });

  it("opens Google Play with the creator in the install referrer, encoded once", () => {
    expect(referrerOf("MAYA")).toBe("creator=MAYA");
    expect(playUrl("com.example.tidewise", "MAYA")).toBe(
      "https://play.google.com/store/apps/details?id=com.example.tidewise&referrer=creator%3DMAYA",
    );
    expect(
      decodeURIComponent(
        new URL(playUrl("com.example.tidewise", "MAYA")).searchParams.get("referrer") ?? "",
      ),
    ).toBe("creator=MAYA");
  });
});

describe("Apple's terms on the page", () => {
  it("carry every line Schedule 2 §3.13 requires, in order", () => {
    const lines = termsLines({
      territories: ["us", "au", "nz"],
      provider: "Example Co.",
    });
    expect(lines).toEqual([
      // A creator's code has no expiry: it runs while its redemptions last.
      "While supplies last.",
      "Available in the United States, Australia and New Zealand.",
      "An Apple Account is required.",
      "Codes are not for resale and have no cash value.",
      "Offer provided by Example Co.",
    ]);
    expect(Object.keys(termsRows)).toEqual([
      "expiry",
      "territories",
      "account",
      "resale",
      "provider",
    ]);
  });
});

describe("the limits", () => {
  const now = new Date("2026-10-30T15:42:10Z");

  it("are a table: the word check's, thirty a network an hour", () => {
    expect(limits).toEqual({ wordCheck: { window: "hour", max: 30 } });
  });

  it("count in windows that end within the hour, keyed by the network's hash", () => {
    expect(windowOf("wordCheck", now)).toEqual({
      start: new Date("2026-10-30T15:00:00Z"),
      expiresAt: new Date("2026-10-30T16:00:00Z"),
    });
    expect(limitKey("wordCheck", "n1")).toBe("wordCheck:n1");
    expect([over("wordCheck", 30), over("wordCheck", 31)]).toEqual([false, true]);
  });
});

describe("the agreement", () => {
  it("can't be signed while a draft unless the Mac allows it; reviewed, it can", () => {
    const signed = { agreed: true, typedName: "Maya Sun" };
    expect(signRefusal("draft", false, signed)).toBe(
      "This agreement is a draft for a lawyer's review, and it can't be signed yet.",
    );
    expect(signRefusal("draft", true, signed)).toBeNull();
    expect(signRefusal("reviewed", false, signed)).toBeNull();
    expect(signRefusal("reviewed", false, { agreed: false, typedName: "Maya Sun" })).toBe(
      "Tick “I agree” to sign.",
    );
    expect(signRefusal("reviewed", false, { agreed: true, typedName: " " })).toBe(
      "Type your full name to sign.",
    );
  });

  it("begins with its status, and a file without one is refused", () => {
    expect(docOf("status: reviewed\n\n# Hi", "x.md")).toEqual({
      status: "reviewed",
      fields: { status: "reviewed" },
      body: "# Hi",
    });
    expect(() => docOf("# Hi\n\nNo status.", "x.md")).toThrow("begins with no status");
  });

  it("the sample's v0 is a draft, says first that it is a sample, and every number is the deal's", () => {
    const doc = portalFiles().agreement("tidewise", "v0");
    expect(doc?.status).toBe("draft");
    expect(doc?.body.split("\n")[0]).toBe(
      "> A sample agreement, to be replaced by one a lawyer has read. It is not for signing.",
    );
    const text = filled(
      doc ?? { status: "draft", fields: {}, body: "" },
      agreementFields(
        "Tidewise",
        "Maya Sun",
        { shareBps: 5000, windowMonths: 12, freePeriod: "ONE_MONTH", feeCents: 10000 },
        { holdDays: 45, minimumCents: 2500, payday: 15 },
        "USD",
      ),
    );
    expect(text).not.toContain("{{");
    expect(text).toContain("Tidewise pays you 50% of the proceeds");
    expect(text).toContain("for 12 months");
    expect(text).toContain("a guaranteed fee of $100.00");
    expect(text).toContain("on the 15th of each month");
    expect(text).toContain("Each payment waits 45 days");
    expect(text).toContain("at least $25.00");
  });

  it("the sample's terms are a draft that says so, and name who provides the offer", () => {
    const terms = portalFiles().terms("tidewise");
    expect(terms?.status).toBe("draft");
    expect(terms?.fields.provider).toBe("Example Co.");
    expect(terms?.body).toMatch(/^> This is a draft for a lawyer's review/);
  });
});

describe("the theme, read from the sample's stylesheet", () => {
  const css = readFileSync(
    fileURLToPath(new URL("../../../portal/tidewise/theme.css", import.meta.url)),
    "utf8",
  );

  it("takes every token the portal reads, and Geist's faces from the portal's fonts", () => {
    const theme = themeFromCss(css, { source: "portal/tidewise/theme.css", readOn: "2026-11-28" });
    expect(Object.keys(theme.tokens).sort()).toEqual([...portalTokenNames].sort());
    expect(theme.tokens["--scheme"]).toBe("light");
    expect(theme.tokens["--font-sans"]).toMatch(/^"Geist", "Geist Fallback", system-ui/);
    expect(theme.tokens["--ground"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(theme.tokens["--column"]).toBe("40rem");
    expect(theme.fonts.map((face) => face["font-family"])).toEqual([
      '"Geist"',
      '"Geist Fallback"',
      '"Geist Mono"',
      '"Geist Mono Fallback"',
    ]);
    expect(Theme.safeParse(theme).success).toBe(true);
  });

  it("refuses a stylesheet missing a token, naming it", () => {
    expect(() =>
      themeFromCss(css.replace(/--accent:[^;]*;/, ""), { source: "x", readOn: "2026-10-30" }),
    ).toThrow("missing --accent");
  });

  it("refuses a font face reaching outside the portal's fonts", () => {
    const outside = `${css}\n@font-face{font-family:"X";src:url("https://example.com/x.woff2")}`;
    expect(() => themeFromCss(outside, { source: "x", readOn: "2026-10-30" })).toThrow();
  });
});

describe("the program's portal settings", () => {
  it("are rows of the program's registry, each with its line", () => {
    for (const key of ["goHost", "creatorsHost", "androidPackage", "agreementVersion"] as const) {
      expect(programSettings[key].default).toBeNull();
      expect(programSettings[key].line.length).toBeGreaterThan(20);
    }
  });
});
