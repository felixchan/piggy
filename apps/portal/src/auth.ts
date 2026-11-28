import { createHmac } from "node:crypto";
import { portalOrigin } from "@piggy/creators";
import { type Database, schema } from "@piggy/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink } from "better-auth/plugins";

/** How long a sign-in link works. */
export const LINK_MINUTES = 15;

/** Where the creators' auth answers, on the creators' host: never the owner's `/api/auth`. */
export const CREATOR_AUTH_PATH = "/auth";

/** What the portal does with a sign-in link Better Auth made: writes it as the app's email. */
export type SendLink = (link: { email: string; url: string; token: string }) => Promise<void>;

/**
 * The creators' own secret, derived from `BETTER_AUTH_SECRET` under a name
 * of its own, so nothing the owner's instance signs ever verifies here.
 */
export const creatorSecret = (secret: string): string =>
  createHmac("sha256", secret).update("piggy-portal/creators").digest("base64");

/**
 * **The creators' sign-in, one Better Auth instance per creators' host:**
 * a link by email (its magic link, used once, for 15
 * minutes), its own tables (`creator_user`, `creator_session`, …), its
 * own cookie (`creators.session_token`, on that host alone), and its own
 * base path. No password, and never the owner's: an owner's session is
 * neither read nor made here. Who may ask for a link is the portal's to
 * decide before it asks; the instance only makes and checks it.
 */
export const creatorAuth = (db: Database, host: string, secret: string, send: SendLink) => {
  const origin = portalOrigin(host);
  return betterAuth({
    appName: "Creators",
    basePath: CREATOR_AUTH_PATH,
    baseURL: origin,
    secret: creatorSecret(secret),
    trustedOrigins: [origin],
    database: drizzleAdapter(db, { provider: "pg", schema: schema.creatorAuthSchema }),
    user: { modelName: "creatorUser" },
    session: { modelName: "creatorSession" },
    account: { modelName: "creatorAccount" },
    verification: { modelName: "creatorVerification" },
    emailAndPassword: { enabled: false },
    plugins: [
      magicLink({
        expiresIn: LINK_MINUTES * 60,
        storeToken: "hashed",
        sendMagicLink: ({ email, url, token }) => send({ email, url, token }),
      }),
    ],
    advanced: { cookiePrefix: "creators" },
    telemetry: { enabled: false },
  });
};
export type CreatorAuth = ReturnType<typeof creatorAuth>;
