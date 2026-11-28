import { projects } from "@piggy/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";

const ProjectParam = z.object({ slug: z.string().min(1) });
const SourceParam = ProjectParam.extend({ source: z.string().min(1) });
const noProject = { error: "no such project" as const };

/**
 * A project's imports, under `/api/projects/:slug/imports`: each source's
 * state and latest import, and Run now.
 */
export const importRoutes = ({ db, imports, log }: Services) =>
  new Hono<AppEnv>()
    .get("/:slug/imports", valid("param", ProjectParam), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      return c.json({ imports: await imports.list(project.id) });
    })
    .post("/:slug/imports/:source", valid("param", SourceParam), async (c) => {
      const { slug, source } = c.req.valid("param");
      const project = await projects.bySlug(db, slug);
      if (!project) return c.json(noProject, 404);
      const started = await imports.start(project.id, source, "manual");
      if (!started.ok) return c.json({ error: "not ready" as const, reason: started.reason }, 409);
      log("import queued", { project: slug, source, importId: started.import.id });
      return c.json({ import: started.import }, 202);
    });
