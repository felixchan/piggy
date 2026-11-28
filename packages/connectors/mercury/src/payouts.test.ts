import { paymentMethodOf, taxFormExpiresAt, taxFormOf } from "@piggy/creators";
import { describe, expect, it } from "vitest";
import { MercuryRefused } from "./client.ts";
import { mercuryPayouts } from "./payouts.ts";

const mercury = mercuryPayouts.declaration;

describe("how Mercury pays a creator", () => {
  it("is ACH in the US with a W-9, and an international wire abroad with a W-8BEN", () => {
    expect(paymentMethodOf(mercury, "us")).toBe("ach");
    expect(paymentMethodOf(mercury, "au")).toBe("internationalWire");
    expect(paymentMethodOf(mercury, "nz")).toBe("internationalWire");
    expect(taxFormOf(mercury, "ach")).toBe("w9");
    expect(taxFormOf(mercury, "internationalWire")).toBe("w8ben");
  });

  it("keeps a W-8BEN three years, and a W-9 until something changes", () => {
    const onFile = new Date("2026-10-30T15:00:00Z");
    expect(taxFormExpiresAt(mercury, "internationalWire", onFile)).toEqual(
      new Date("2029-10-30T15:00:00Z"),
    );
    expect(taxFormExpiresAt(mercury, "ach", onFile)).toBeNull();
  });

  it("files the 1099-NEC at $2,000 for a W-9's holder, and pays in US dollars", () => {
    expect(mercury.yearEnd).toMatchObject({ form: "1099-NEC", defaultThresholdCents: 200_000 });
    expect(mercury.taxForms.w9?.yearEnd).toBe(true);
    expect(mercury.taxForms.w8ben?.yearEnd).toBe(false);
    expect(mercury.currencies).toEqual(["USD"]);
  });

  it("reads a reused key's 409 back, fails on any other 4xx but 429, and retries the rest", () => {
    expect(mercuryPayouts.refusalOf(new MercuryRefused(409, "reused"))).toBe("reused");
    expect(mercuryPayouts.refusalOf(new MercuryRefused(400, "the 24-hour rule"))).toBe("final");
    expect(mercuryPayouts.refusalOf(new MercuryRefused(429, "slow down"))).toBeNull();
    expect(mercuryPayouts.refusalOf(new MercuryRefused(503, "down"))).toBeNull();
    expect(mercuryPayouts.refusalOf(new Error("the network"))).toBeNull();
  });
});
