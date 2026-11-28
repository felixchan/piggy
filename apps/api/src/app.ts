import { Hono } from "hono";
import { doorRoutes } from "./door/mcp.ts";
import { agentRoutes } from "./routes/agents.ts";
import { boardRoutes } from "./routes/board.ts";
import { changeRoutes } from "./routes/changes.ts";
import { connectionRoutes, projectConnectionRoutes } from "./routes/connections.ts";
import { creatorRoutes } from "./routes/creators.ts";
import { doorInfoRoutes } from "./routes/door.ts";
import { healthRoutes } from "./routes/health.ts";
import { hookRoutes } from "./routes/hooks.ts";
import { importRoutes } from "./routes/imports.ts";
import { ledgerRoutes } from "./routes/ledger.ts";
import { linkRoutes } from "./routes/links.ts";
import { listingRoutes } from "./routes/listings.ts";
import { momentRoutes } from "./routes/moments.ts";
import { outreachRoutes } from "./routes/outreach.ts";
import { payoutRoutes } from "./routes/payouts.ts";
import { projectRoutes } from "./routes/projects.ts";
import { proposalRoutes } from "./routes/proposals.ts";
import { runRoutes } from "./routes/runs.ts";
import { taskRoutes } from "./routes/tasks.ts";
import { toolRoutes } from "./routes/tools.ts";
import { unsubscribeRoutes } from "./routes/unsubscribe.ts";
import { watchRoutes } from "./routes/watches.ts";
import type { AppEnv, Services } from "./services.ts";
import { twoFactorFirst, twoFactorGate } from "./two-factor.ts";

/**
 * The owner's api. Better Auth answers `/api/auth/*`, a service's webhook
 * `/api/hooks/*`, authorized by its connection, and `/api/health` anyone;
 * every other `/api/*` route needs a session, and, where the box requires
 * it, two-factor turned on (`two-factor.ts`). An unexpected error is logged
 * through the redacting log and answered with no detail.
 */
const ownerApi = (services: Services) =>
  new Hono<AppEnv>()
    .basePath("/api")
    .onError((error, c) => {
      services.log("request failed", { method: c.req.method, path: c.req.path, error });
      return c.json({ error: "internal" as const }, 500);
    })
    .on(["GET", "POST"], "/auth/*", (c) => services.auth.handler(c.req.raw))
    .route("/hooks", hookRoutes(services))
    .route("/health", healthRoutes(services))
    .use(async (c, next) => {
      const session = await services.auth.session(c.req.raw.headers);
      if (!session) return c.json({ error: "unauthorized" as const }, 401);
      c.set("session", session);
      await next();
    })
    .use(twoFactorGate(services))
    .get("/session", (c) =>
      c.json({
        user: c.var.session.user,
        twoFactorFirst: twoFactorFirst(services, c.var.session),
        /** The owner's zone, which the console counts the owner's days in. */
        zone: services.zone,
      }),
    )
    .route("/tools", toolRoutes(services))
    .route("/projects", projectRoutes(services))
    .route("/projects", projectConnectionRoutes(services))
    .route("/projects", importRoutes(services))
    .route("/projects", ledgerRoutes(services))
    .route("/connections", connectionRoutes(services))
    .route("/projects", boardRoutes(services))
    .route("/projects", listingRoutes(services))
    .route("/projects", linkRoutes(services))
    .route("/projects", momentRoutes(services))
    .route("/projects", changeRoutes(services))
    .route("/projects", creatorRoutes(services))
    .route("/projects", payoutRoutes(services))
    .route("/projects", outreachRoutes(services))
    .route("/runs", runRoutes(services))
    .route("/watches", watchRoutes(services))
    .route("/agents", agentRoutes(services))
    .route("/door", doorInfoRoutes(services))
    .route("/proposals", proposalRoutes(services))
    .route("/tasks", taskRoutes(services));

/**
 * The HTTP api: the owner's `/api`; the door, `/mcp`, where agents speak
 * MCP with their own keys and never reach `/api`; and `/u`, the
 * unsubscribe links anyone may use.
 */
export const createApp = (services: Services) =>
  new Hono()
    .route("/mcp", doorRoutes(services))
    .route("/u", unsubscribeRoutes(services))
    .route("/", ownerApi(services));

/** The owner's api's type, for `hono/client`: the console calls it typed end to end. */
export type AppType = ReturnType<typeof ownerApi>;
