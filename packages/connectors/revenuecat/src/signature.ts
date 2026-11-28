import type { Delivery } from "@piggy/core";

/** The header RevenueCat signs each delivery in, when HMAC signing is on. */
export const SIGNATURE_HEADER = "x-revenuecat-webhook-signature";

/** How far a signature's time may be from now: clock skew and the POST's own latency. */
export const SIGNATURE_TOLERANCE_S = 300;

const encoder = new TextEncoder();

/** `t=<unix seconds>,v1=<hex>`: its parts, by name. */
const partsOf = (header: string) =>
  new Map(
    header.split(",").map((part) => {
      const at = part.indexOf("=");
      return [part.slice(0, at).trim(), part.slice(at + 1).trim()] as const;
    }),
  );

const bytesOfHex = (hex: string): Uint8Array<ArrayBuffer> | undefined =>
  /^(?:[0-9a-f]{2})+$/i.test(hex)
    ? Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16))
    : undefined;

/**
 * Whether a delivery carries RevenueCat's signature, made with this signing
 * secret: an HMAC-SHA256 of `<t>.<the body as it came>`, its `t` within
 * five minutes of now (RevenueCat's webhooks page, 2026-10-30). Web
 * Crypto's verify compares in constant time.
 */
export const signedBy = async (
  delivery: Delivery,
  signingSecret: string,
  now: Date,
): Promise<boolean> => {
  const parts = partsOf(delivery.headers.get(SIGNATURE_HEADER) ?? "");
  const t = parts.get("t") ?? "";
  const signature = bytesOfHex(parts.get("v1") ?? "");
  if (!/^\d+$/.test(t) || !signature) return false;
  if (Math.abs(now.getTime() / 1000 - Number(t)) > SIGNATURE_TOLERANCE_S) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(signingSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify("HMAC", key, signature, encoder.encode(`${t}.${delivery.body}`));
};
