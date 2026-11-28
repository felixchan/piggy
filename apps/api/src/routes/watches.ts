import { NewWatch, Slug, WatchPatch } from "@piggy/core";
import { projects, watches } from "@piggy/db";
import { getTool } from "@piggy/registry";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { type Issue, invalid, parseWith, valid } from "../validate.ts";
import { projectExists } from "./lookup.ts";

const WatchId = z.object({ id: z.uuid() });
const noWatch = { error: "no such watch" as const };

/** Each input checked against the tool's own schema, so a 400 names `inputs.<n>.<field>`. */
const parseInputs = (toolId: string, inputs: readonly unknown[]) => {
  const tool = getTool(toolId);
  if (!tool) return { ok: false as const, issues: [{ field: "toolId", message: "no such tool" }] };
  const parsed = inputs.map((input, index) => parseWith(tool.input, input, ["inputs", index]));
  const issues: Issue[] = parsed.flatMap((p) => (p.ok ? [] : p.issues));
  return issues.length > 0
    ? { ok: false as const, issues }
    : { ok: true as const, inputs: parsed.flatMap((p) => (p.ok ? [p.value] : [])) };
};

export const watchRoutes = ({ db, queue }: Services) =>
  new Hono<AppEnv>()
    .get("/", valid("query", z.object({ project: Slug.optional() })), async (c) => {
      const { project: slug } = c.req.valid("query");
      const project = slug === undefined ? undefined : await projects.bySlug(db, slug);
      if (slug !== undefined && !project) return c.json({ error: "no such project" as const }, 404);
      return c.json({ watches: await watches.list(db, { projectId: project?.id }) });
    })
    .post("/", valid("json", NewWatch), async (c) => {
      const body = c.req.valid("json");
      const parsed = parseInputs(body.toolId, body.inputs);
      if (!parsed.ok) return invalid(c, parsed.issues);
      if (!(await projectExists(db, body.projectId))) {
        return invalid(c, [{ field: "projectId", message: "no such project" }]);
      }
      const watch = await watches.create(db, { ...body, inputs: parsed.inputs });
      await queue.syncWatch(watch);
      return c.json({ watch }, 201);
    })
    .get("/:id", valid("param", WatchId), async (c) => {
      const { id } = c.req.valid("param");
      const watch = await watches.get(db, id);
      if (!watch) return c.json(noWatch, 404);
      return c.json({ watch, firings: await watches.firings(db, id) });
    })
    .patch("/:id", valid("param", WatchId), valid("json", WatchPatch), async (c) => {
      const { id } = c.req.valid("param");
      const patch = c.req.valid("json");
      const existing = await watches.get(db, id);
      if (!existing) return c.json(noWatch, 404);
      const parsed = parseInputs(existing.toolId, patch.inputs ?? existing.inputs);
      if (!parsed.ok) return invalid(c, parsed.issues);
      if (!(await projectExists(db, patch.projectId))) {
        return invalid(c, [{ field: "projectId", message: "no such project" }]);
      }
      const watch = await watches.update(db, id, { ...patch, inputs: parsed.inputs });
      if (!watch) return c.json(noWatch, 404);
      await queue.syncWatch(watch);
      return c.json({ watch });
    })
    .delete("/:id", valid("param", WatchId), async (c) => {
      const watch = await watches.remove(db, c.req.valid("param").id);
      if (!watch) return c.json(noWatch, 404);
      await queue.removeWatch(watch.id);
      return c.json({ deleted: watch.id });
    });
