import { NewProject, ProjectPatch } from "@piggy/core";
import { projects } from "@piggy/db";
import { Hono } from "hono";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";

export const projectRoutes = ({ db }: Services) =>
  new Hono<AppEnv>()
    .get("/", async (c) => c.json({ projects: await projects.list(db) }))
    .post("/", valid("json", NewProject), async (c) => {
      const body = c.req.valid("json");
      if (await projects.bySlug(db, body.slug)) {
        return c.json(
          { error: "invalid" as const, issues: [{ field: "slug", message: "already taken" }] },
          409,
        );
      }
      return c.json({ project: await projects.create(db, body) }, 201);
    })
    .get("/:slug", async (c) => {
      const project = await projects.bySlug(db, c.req.param("slug"));
      return project ? c.json({ project }) : c.json({ error: "no such project" as const }, 404);
    })
    .patch("/:slug", valid("json", ProjectPatch), async (c) => {
      const project = await projects.update(db, c.req.param("slug"), c.req.valid("json"));
      return project ? c.json({ project }) : c.json({ error: "no such project" as const }, 404);
    });
