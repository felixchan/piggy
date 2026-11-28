import { Slug } from "@piggy/core";
import { projects } from "@piggy/db";
import { tools } from "@piggy/registry";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";
import { describeTool } from "../work/tools.ts";

export const toolRoutes = ({ db }: Services) =>
  new Hono<AppEnv>().get("/", valid("query", z.object({ project: Slug.optional() })), async (c) => {
    const { project: slug } = c.req.valid("query");
    const project = slug === undefined ? undefined : await projects.bySlug(db, slug);
    if (slug !== undefined && !project) return c.json({ error: "no such project" as const }, 404);
    return c.json({ tools: tools.map((tool) => describeTool(tool, project?.context)) });
  });
