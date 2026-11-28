import { DayRange, Dimension, MetricKey } from "@piggy/core";
import { ledger, projects } from "@piggy/db";
import { grains, metricsRead, series } from "@piggy/metrics";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";
import { numbersOf, SummaryQuery } from "../work/numbers.ts";

const ProjectParam = z.object({ slug: z.string().min(1) });
const noProject = { error: "no such project" as const };

const SeriesQuery = z.intersection(
  DayRange,
  z.object({
    metric: MetricKey,
    grain: z.enum(grains).default("day"),
    by: Dimension.optional(),
    /** With `by`: the largest this many lines, and "other". */
    top: z.coerce.number().int().min(1).max(20).optional(),
  }),
);

/**
 * A project's ledger, under `/api/projects/:slug/ledger`: the arithmetic of
 * `@piggy/metrics`, computed here on the server and never stored. The
 * summary is `numbersOf`, which the door's `numbers.read` reads too.
 */
export const ledgerRoutes = ({ db, imports }: Services) =>
  new Hono<AppEnv>()
    .get(
      "/:slug/ledger/series",
      valid("param", ProjectParam),
      valid("query", SeriesQuery),
      async (c) => {
        const project = await projects.bySlug(db, c.req.valid("param").slug);
        if (!project) return c.json(noProject, 404);
        const { metric, from, until, grain, by, top } = c.req.valid("query");
        const facts = await ledger.facts(db, project.id, {
          from,
          until,
          metrics: metricsRead(metric),
        });
        return c.json({ series: series(facts, metric, { grain, by, top }) });
      },
    )
    .get(
      "/:slug/ledger/summary",
      valid("param", ProjectParam),
      valid("query", SummaryQuery),
      async (c) => {
        const project = await projects.bySlug(db, c.req.valid("param").slug);
        if (!project) return c.json(noProject, 404);
        return c.json(await numbersOf({ db, imports }, project, c.req.valid("query")));
      },
    );
