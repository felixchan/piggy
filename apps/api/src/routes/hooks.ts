import { getConnector, isConnectorKind } from "@piggy/connectors";
import { DeliveryRefused } from "@piggy/core";
import { projects } from "@piggy/db";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv, Services } from "../services.ts";

/** Where a source's webhook delivers for a project. */
export const hookPath = (source: string, slug: string) => `/api/hooks/${source}/${slug}`;

/** The most one delivery may weigh: RevenueCat's events are a few kilobytes. */
const MAX_DELIVERY_BYTES = 256 * 1024;

const noHook = { error: "no such webhook" as const };
const unauthorized = { error: "unauthorized" as const };
const unreadable = { error: "unreadable" as const };

const jsonOf = (text: string): { ok: true; value: unknown } | { ok: false } => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
};

/**
 * Webhooks, under `/api/hooks/:source/:slug`: **outside the owner's
 * sign-in.** A delivery is authorized by its connection (the
 * `Authorization` header Piggy made for it, and any signature), read by
 * the source's importer, and written through `importService`'s one path as
 * an import with the `webhook` trigger. It answers 200 once the rows are
 * stored; a redelivery writes nothing and still answers 200. A refused
 * delivery writes nothing: 401 unauthorized, 400 unreadable.
 */
export const hookRoutes = ({ db, connections, imports, log }: Services) =>
  new Hono<AppEnv>().post(
    "/:source/:slug",
    bodyLimit({ maxSize: MAX_DELIVERY_BYTES, onError: (c) => c.json(unreadable, 413) }),
    async (c) => {
      const { source, slug } = c.req.param();
      const takes =
        isConnectorKind(source) &&
        getConnector(source)?.webhook !== undefined &&
        imports.takesDeliveries(source);
      if (!takes) return c.json(noHook, 404);

      const project = await projects.bySlug(db, slug);
      const delivery = { body: await c.req.text(), headers: c.req.raw.headers };
      if (!project || !(await connections.authorizeDelivery(project.id, source, delivery))) {
        log("delivery refused", { source, project: slug });
        return c.json(unauthorized, 401);
      }

      const body = jsonOf(delivery.body);
      if (!body.ok) return c.json(unreadable, 400);
      try {
        const delivered = await imports.deliver(project.id, source, body.value);
        if (!delivered) return c.json(noHook, 404);
        const { id, status, rowsWritten, error } = delivered.import;
        log("delivery received", {
          source,
          project: slug,
          importId: id,
          status,
          rowsWritten,
          skipped: delivered.skipped,
          error,
        });
        // Not stored: RevenueCat retries a delivery that isn't answered 200.
        return status === "succeeded" ? c.json({ ok: true as const }) : c.json({ error }, 500);
      } catch (error) {
        if (!(error instanceof DeliveryRefused)) throw error;
        log("delivery unreadable", { source, project: slug, error });
        return c.json(unreadable, 400);
      }
    },
  );
