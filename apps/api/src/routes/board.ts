import {
  boardRows,
  candidates,
  estimate,
  type Found,
  inputOf,
  planRefresh,
  readAsks,
  readLatest,
  sourceIds,
  sources,
} from "@piggy/board";
import type { ProjectContext } from "@piggy/core";
import { type Database, enqueueRuns, projects, runs } from "@piggy/db";
import { Hono } from "hono";
import type { AppEnv, Services } from "../services.ts";

const toolIds = sourceIds.map((source) => sources[source].tool.id);

const foundOf = (cells: readonly runs.InCell[]): Found[] =>
  cells.map(({ term, country, run }) => ({
    toolId: run.toolId,
    term,
    country,
    id: run.id,
    at: run.queuedAt.toISOString(),
    output: run.output,
  }));

/**
 * What the board knows of a project's cells: each one's latest answer, and
 * the ones being asked. The listing reads it over its own countries.
 */
export const readCells = async (
  db: Database,
  context: Pick<ProjectContext, "terms" | "countries">,
) => {
  const query = { toolIds, terms: context.terms, countries: context.countries };
  const [answered, asked] = await Promise.all([
    runs.latestPerCell(db, { ...query, statuses: ["succeeded"] }),
    runs.latestPerCell(db, { ...query, statuses: ["queued", "running"] }),
  ]);
  return { latest: readLatest(foundOf(answered)), asking: readAsks(foundOf(asked)) };
};

const noProject = { error: "no such project" as const };

/** A project's term board, computed by `@piggy/board` from the runs Piggy already has. */
export const boardRoutes = ({ db, queue }: Services) =>
  new Hono<AppEnv>()
    .get("/:slug/board", async (c) => {
      const project = await projects.bySlug(db, c.req.param("slug"));
      if (!project) return c.json(noProject, 404);
      const { context } = project;
      const { latest, asking } = await readCells(db, context);
      return c.json({
        rows: boardRows(context, latest),
        candidates: candidates(context, latest),
        /** What a refresh would make now. */
        refresh: estimate(planRefresh(context, latest, asking)),
        /** How many cells have a run queued or running. */
        asking: asking.length,
      });
    })
    .post("/:slug/board/refresh", async (c) => {
      const project = await projects.bySlug(db, c.req.param("slug"));
      if (!project) return c.json(noProject, 404);
      const { latest, asking } = await readCells(db, project.context);
      const plan = planRefresh(project.context, latest, asking);
      for (const [source, asks] of Map.groupBy(plan, (ask) => ask.source)) {
        await enqueueRuns(
          db,
          queue,
          sources[source].tool,
          asks.map((ask) => ({
            input: inputOf(ask),
            trigger: "manual" as const,
            projectId: project.id,
            watchId: null,
          })),
        );
      }
      return c.json({ queued: plan.length });
    });
