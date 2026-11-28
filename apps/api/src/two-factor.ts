import type { MiddlewareHandler } from "hono";
import type { AppEnv, Services, Session } from "./services.ts";

/**
 * What the owner reaches before turning two-factor on, where the box
 * requires it: who is signed in, for Settings. Better Auth's own routes,
 * two-factor's among them, are answered before the session is read.
 */
const openBeforeTwoFactor: ReadonlySet<string> = new Set(["/api/session"]);

/** Whether this owner must turn two-factor on before anything else. */
export const twoFactorFirst = ({ requireTwoFactor }: Services, session: Session): boolean =>
  requireTwoFactor && !session.user.twoFactorEnabled;

/** Every owner route but those open before it answers 403 "turn on two-factor first". */
export const twoFactorGate =
  (services: Services): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    if (twoFactorFirst(services, c.var.session) && !openBeforeTwoFactor.has(c.req.path)) {
      return c.json(
        { error: "two-factor first" as const, reason: "Turn on two-factor first, in Settings." },
        403,
      );
    }
    await next();
  };
