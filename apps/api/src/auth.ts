import { type TwoFactorCodeKind, twoFactorCodeKind } from "@piggy/core";
import { type Database, schema } from "@piggy/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";
import type { Services } from "./services.ts";

/**
 * Sign-up is closed over HTTP: the console has one owner. The only open
 * instance is the one `pnpm owner:create` makes in the terminal.
 */
const signUps = { closed: true, open: false } as const;
export type SignUp = keyof typeof signUps;

export interface AuthConfig {
  secret: string;
  baseURL: string;
}

/**
 * Email and password, and the owner's two-factor: Better Auth's `twoFactor`
 * plugin, TOTP with backup codes. Turning it on takes the password, then a
 * code to confirm (the plugin's own flow); turning it off takes the password
 * and a code, which the plugin alone doesn't ask, so a hook asks it first.
 */
export const createAuth = (db: Database, config: AuthConfig, signUp: SignUp = "closed") => {
  const auth = betterAuth({
    appName: "Piggy",
    basePath: "/api/auth",
    secret: config.secret,
    baseURL: config.baseURL,
    trustedOrigins: [config.baseURL],
    database: drizzleAdapter(db, { provider: "pg", schema: schema.authSchema }),
    emailAndPassword: { enabled: true, disableSignUp: signUps[signUp] },
    plugins: [twoFactor({ issuer: "Piggy" })],
    hooks: {
      before: createAuthMiddleware(async (ctx): Promise<void> => {
        if (ctx.path !== "/two-factor/disable") return;
        const code: unknown = ctx.body?.code;
        if (typeof code !== "string" || code === "") {
          throw new APIError("BAD_REQUEST", { message: "Turning two-factor off takes a code." });
        }
        await confirmCode[twoFactorCodeKind(code)](code, ctx.headers ?? new Headers());
      }),
    },
    telemetry: { enabled: false },
  });

  /** A code checked against the signed-in owner's authenticator or backup codes; a wrong one throws. */
  const confirmCode: Record<
    TwoFactorCodeKind,
    (code: string, headers: Headers) => Promise<unknown>
  > = {
    totp: (code, headers) => auth.api.verifyTOTP({ body: { code }, headers }),
    backup: (code, headers) =>
      auth.api.verifyBackupCode({ body: { code, disableSession: true }, headers }),
  };

  return auth;
};

export type Auth = ReturnType<typeof createAuth>;

/** What the routes are given of Better Auth: its handler, and the session a request carries. */
export const authService = (auth: Auth): Services["auth"] => ({
  handler: auth.handler,
  session: async (headers) => {
    const found = await auth.api.getSession({ headers });
    return (
      found && {
        user: {
          id: found.user.id,
          email: found.user.email,
          name: found.user.name,
          twoFactorEnabled: found.user.twoFactorEnabled === true,
        },
      }
    );
  },
});
