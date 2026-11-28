import { FileRun, LatestRunQuery, NewRun, RunQuery } from "@piggy/core";
import { runs } from "@piggy/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { invalid, valid } from "../validate.ts";
import { startRun } from "../work/runs.ts";
import { projectExists, projectFilter } from "./lookup.ts";

const RunId = z.object({ id: z.uuid() });
const noRun = { error: "no such run" as const };

export const runRoutes = ({ db, queue }: Services) =>
  new Hono<AppEnv>()
    .get("/", valid("query", RunQuery), async (c) => {
      const { tool, project, status, q, cursor, limit } = c.req.valid("query");
      const filter = await projectFilter(db, project);
      if (!filter.found) return c.json({ error: "no such project" as const }, 404);
      const page = await runs.list(db, {
        toolId: tool,
        projectId: filter.projectId,
        status,
        q,
        cursor,
        limit,
      });
      return c.json(page);
    })
    .post("/", valid("json", NewRun), async (c) => {
      const { toolId, input, projectId } = c.req.valid("json");
      const started = await startRun(
        { db, queue },
        { toolId, input, projectId: projectId ?? null },
      );
      return "issues" in started ? invalid(c, started.issues) : c.json(started, 201);
    })
    .get("/latest", valid("query", LatestRunQuery), async (c) => {
      const { tool, term, country } = c.req.valid("query");
      const [latest] = await runs.latestPerCell(db, {
        toolIds: [tool],
        terms: [term],
        countries: [country],
        statuses: ["succeeded"],
      });
      return c.json({ run: latest?.run ?? null });
    })
    .get("/:id", valid("param", RunId), async (c) => {
      const run = await runs.get(db, c.req.valid("param").id);
      return run ? c.json({ run }) : c.json(noRun, 404);
    })
    .patch("/:id", valid("param", RunId), valid("json", FileRun), async (c) => {
      const { projectId } = c.req.valid("json");
      if (!(await projectExists(db, projectId))) {
        return invalid(c, [{ field: "projectId", message: "no such project" }]);
      }
      const run = await runs.file(db, c.req.valid("param").id, projectId);
      return run ? c.json({ run }) : c.json(noRun, 404);
    })
    .get("/:id/previous", valid("param", RunId), async (c) => {
      const run = await runs.get(db, c.req.valid("param").id);
      if (!run) return c.json(noRun, 404);
      return c.json({ previous: (await runs.previous(db, run)) ?? null });
    })
    .get("/:id/history", valid("param", RunId), async (c) => {
      const run = await runs.get(db, c.req.valid("param").id);
      if (!run) return c.json(noRun, 404);
      return c.json({ history: await runs.history(db, run) });
    });
