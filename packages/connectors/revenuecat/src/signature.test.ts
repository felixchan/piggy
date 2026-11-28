import { describe, expect, it } from "vitest";
import { RevenueCatSecret, revenueCat } from "./connector.ts";
import { SIGNATURE_HEADER, signedBy } from "./signature.ts";

const signingSecret = "whsec_test0123456789";
const body = '{"api_version":"1.0","event":{"id":"evt1","type":"TEST"}}';
const now = new Date("2026-10-30T12:00:00Z");
const t = String(now.getTime() / 1000);

/** A signature as RevenueCat's webhooks page shows it made: HMAC-SHA256 of `<t>.<body>`, in hex. */
const sign = async (at: string, payload: string, secret = signingSecret) => {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(`${at}.${payload}`)),
  );
  return `t=${at},v1=${Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("")}`;
};

const delivery = (headers: Record<string, string>, payload = body) => ({
  body: payload,
  headers: new Headers(headers),
});

describe("RevenueCat's webhook signature", () => {
  it("is good when made over the body as it came, with the secret, within five minutes", async () => {
    expect(
      await signedBy(delivery({ [SIGNATURE_HEADER]: await sign(t, body) }), signingSecret, now),
    ).toBe(true);
    const fourMinutesAgo = String(Number(t) - 240);
    const late = delivery({ [SIGNATURE_HEADER]: await sign(fourMinutesAgo, body) });
    expect(await signedBy(late, signingSecret, now)).toBe(true);
  });

  it("is refused when the body, the secret or the time is not the one signed", async () => {
    const signed = await sign(t, body);
    const refused = [
      delivery({ [SIGNATURE_HEADER]: signed }, body.replace("TEST", "RENEWAL")),
      delivery({ [SIGNATURE_HEADER]: await sign(t, body, "whsec_other") }),
      delivery({ [SIGNATURE_HEADER]: await sign(String(Number(t) - 301), body) }),
      delivery({ [SIGNATURE_HEADER]: signed.replace(/v1=../, "v1=zz") }),
      delivery({ [SIGNATURE_HEADER]: "t=,v1=" }),
      delivery({}),
    ];
    for (const d of refused) expect(await signedBy(d, signingSecret, now)).toBe(false);
  });
});

describe("the RevenueCat connector's webhook", () => {
  const verify = revenueCat.webhook?.verify;
  if (!verify) throw new Error("no webhook");

  it("checks the signature only when a signing secret is saved", async () => {
    const plain = RevenueCatSecret.parse({ apiKey: "sk_test0123456789abcdef" });
    const signing = RevenueCatSecret.parse({ ...plain, webhookSigningSecret: signingSecret });
    expect(await verify(delivery({}), plain, now)).toBe(true);
    expect(await verify(delivery({}), signing, now)).toBe(false);
    expect(await verify(delivery({ [SIGNATURE_HEADER]: await sign(t, body) }), signing, now)).toBe(
      true,
    );
  });

  it("says how to switch it on, and that it needs a public address", () => {
    expect(revenueCat.webhook?.help[0]?.text).toMatch(/needs a public address/);
  });
});
