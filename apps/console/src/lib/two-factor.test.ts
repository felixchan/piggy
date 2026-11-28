import { describe, expect, it } from "vitest";
import { secretOf } from "./two-factor.ts";

describe("secretOf", () => {
  it("reads the base32 secret out of a totpURI", () => {
    expect(
      secretOf("otpauth://totp/Piggy:owner%40piggy.test?secret=GEZDGNBV&issuer=Piggy&digits=6"),
    ).toBe("GEZDGNBV");
  });
});
