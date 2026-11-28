import { type ConnectionView, NotConnected } from "@piggy/connections";
import { type ConnectorKind, getConnector, isConnectorKind } from "@piggy/connectors";
import { SaveConnection } from "@piggy/core";
import { projects } from "@piggy/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { type Issue, invalid, parseWith, valid } from "../validate.ts";
import { hookPath } from "./hooks.ts";

/** How long a check may take before it is recorded as unavailable. */
const CHECK_TIMEOUT_MS = 20_000;

const ProjectParam = z.object({ slug: z.string().min(1) });
const KindParam = ProjectParam.extend({ kind: z.string().min(1) });

const noProject = { error: "no such project" as const };
const noConnector = { error: "no such connector" as const };

/** The project and the connector a path names, or which of them is missing. */
const locate = async ({ db }: Services, slug: string, kind: string) => {
  const project = await projects.bySlug(db, slug);
  if (!project) return { found: false, missing: noProject } as const;
  if (!isConnectorKind(kind)) return { found: false, missing: noConnector } as const;
  return { found: true, project, kind } as const;
};

/** The body's settings and secret, each checked by the connector's own schema. */
const parseBody = (kind: ConnectorKind, body: SaveConnection) => {
  const connector = getConnector(kind);
  if (!connector) throw new Error(`no connector "${kind}"`);
  const settings = parseWith(connector.settings, body.settings, ["settings"]);
  const secret =
    body.secret === undefined
      ? ({ ok: true, value: undefined } as const)
      : parseWith(connector.secret, body.secret, ["secret"]);
  const issues: Issue[] = [
    ...(settings.ok ? [] : settings.issues),
    ...(secret.ok ? [] : secret.issues),
  ];
  return settings.ok && secret.ok
    ? ({ ok: true, settings: settings.value, secret: secret.value } as const)
    : ({ ok: false, issues } as const);
};

/**
 * A connection's view with its webhook's address: the path it delivers to,
 * and the URL to enter in the service, or null while Piggy has no public
 * address.
 */
const addressed = (view: ConnectionView, slug: string, publicUrl: string | null) => {
  const path = hookPath(view.kind, slug);
  return {
    ...view,
    webhook: view.webhook && {
      ...view.webhook,
      path,
      url: publicUrl === null ? null : new URL(path, publicUrl).toString(),
    },
  };
};

/**
 * A project's connections, under `/api/projects/:slug/connections`. A
 * response carries settings, status and `hasSecret`, never a secret: the
 * one exception is a webhook's secret, given once by the call that makes
 * it. Each save, check and removal keeps the connection's import schedule
 * in step.
 */
export const projectConnectionRoutes = (services: Services) => {
  const { connections, imports, fetch, log, publicUrl } = services;
  return new Hono<AppEnv>()
    .get("/:slug/connections", valid("param", ProjectParam), async (c) => {
      const { slug } = c.req.valid("param");
      const project = await projects.bySlug(services.db, slug);
      if (!project) return c.json(noProject, 404);
      const views = await connections.list(project.id);
      return c.json({ connections: views.map((view) => addressed(view, slug, publicUrl)) });
    })
    .put(
      "/:slug/connections/:kind",
      valid("param", KindParam),
      valid("json", SaveConnection),
      async (c) => {
        const { slug, kind } = c.req.valid("param");
        const found = await locate(services, slug, kind);
        if (!found.found) return c.json(found.missing, 404);
        const body = parseBody(found.kind, c.req.valid("json"));
        if (!body.ok) return invalid(c, body.issues);
        const connection = await connections.save(found.project.id, found.kind, {
          settings: body.settings,
          secret: body.secret,
        });
        await imports.sync(found.project.id, found.kind);
        log("connection saved", { project: slug, kind, secretGiven: body.secret !== undefined });
        return c.json({ connection });
      },
    )
    .post("/:slug/connections/:kind/check", valid("param", KindParam), async (c) => {
      const { slug, kind } = c.req.valid("param");
      const found = await locate(services, slug, kind);
      if (!found.found) return c.json(found.missing, 404);
      try {
        const connection = await connections.check(found.project.id, found.kind, {
          fetch,
          signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
          log,
        });
        await imports.sync(found.project.id, found.kind);
        return c.json({ connection });
      } catch (error) {
        if (!(error instanceof NotConnected)) throw error;
        return c.json({ error: "not connected" as const, why: error.why }, 409);
      }
    })
    .post("/:slug/connections/:kind/webhook", valid("param", KindParam), async (c) => {
      const { slug, kind } = c.req.valid("param");
      const found = await locate(services, slug, kind);
      if (!found.found) return c.json(found.missing, 404);
      if (!getConnector(found.kind)?.webhook) return c.json({ error: "no webhook" as const }, 404);
      try {
        const made = await connections.makeWebhookSecret(found.project.id, found.kind);
        log("webhook secret made", { project: slug, kind });
        return c.json({
          connection: addressed(made.connection, slug, publicUrl),
          authorization: made.authorization,
        });
      } catch (error) {
        if (!(error instanceof NotConnected)) throw error;
        return c.json({ error: "not connected" as const, why: error.why }, 409);
      }
    })
    .delete("/:slug/connections/:kind", valid("param", KindParam), async (c) => {
      const { slug, kind } = c.req.valid("param");
      const found = await locate(services, slug, kind);
      if (!found.found) return c.json(found.missing, 404);
      const connection = await connections.remove(found.project.id, found.kind);
      if (!connection) return c.json({ error: "no such connection" as const }, 404);
      await imports.sync(found.project.id, found.kind);
      log("connection removed", { project: slug, kind });
      return c.json({ connection });
    });
};

/** Every project's failing connections, under `/api/connections`: home's "needs you". */
export const connectionRoutes = ({ connections }: Services) =>
  new Hono<AppEnv>().get("/failing", async (c) =>
    c.json({ connections: await connections.failing() }),
  );
