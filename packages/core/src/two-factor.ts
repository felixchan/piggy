/**
 * A two-factor code, by its form: six digits are the authenticator's (TOTP),
 * and anything else is one of the backup codes Better Auth makes once
 * (`ab3De-9fK2x`). Sign-in and turning two-factor off both take either.
 */
export type TwoFactorCodeKind = "totp" | "backup";

const authenticatorCode = /^\d{6}$/;

export const twoFactorCodeKind = (code: string): TwoFactorCodeKind =>
  authenticatorCode.test(code) ? "totp" : "backup";
