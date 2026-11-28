import { describe, expect, it } from "vitest";
import { twoFactorCodeKind } from "./two-factor.ts";

describe("twoFactorCodeKind", () => {
  it("reads six digits as the authenticator's, and anything else as a backup code", () => {
    expect(twoFactorCodeKind("042917")).toBe("totp");
    expect(twoFactorCodeKind("ab3De-9fK2x")).toBe("backup");
    expect(twoFactorCodeKind("12345")).toBe("backup");
    expect(twoFactorCodeKind("1234567")).toBe("backup");
  });
});
