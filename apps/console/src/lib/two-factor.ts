import { type TwoFactorCodeKind, twoFactorCodeKind } from "@piggy/core";
import { authClient } from "./auth.ts";

/** The secret a `totpURI` carries, base32, for typing into an authenticator by hand. */
export const secretOf = (totpURI: string): string =>
  new URL(totpURI).searchParams.get("secret") ?? "";

/** An error or none: the shape every Better Auth call answers. */
type Answer = Promise<{ error: { message?: string } | null }>;

/** Each kind of code, checked by its own Better Auth call. */
const verifiers: Record<TwoFactorCodeKind, (code: string) => Answer> = {
  totp: (code) => authClient.twoFactor.verifyTotp({ code }),
  backup: (code) => authClient.twoFactor.verifyBackupCode({ code }),
};

/** The second step of a sign-in: the authenticator's code, or a backup code. */
export const verifyCode = (code: string): Answer => {
  const trimmed = code.trim();
  return verifiers[twoFactorCodeKind(trimmed)](trimmed);
};
