import {
  type Dimension,
  type ExperimentRate,
  experimentRates,
  NewChange,
  NewExperiment,
} from "@piggy/core";
import { changes, projects } from "@piggy/db";
import { filtersOf, MIN_READABLE } from "@piggy/metrics";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { invalid, valid } from "../validate.ts";
import { changesOf } from "../work/changes.ts";

const ProjectParam = z.object({ slug: z.string().min(1) });
const ItemParam = ProjectParam.extend({ id: z.uuid() });

const noProject = { error: "no such project" as const };
const noChange = { error: "no such change" as const };
const noExperiment = { error: "no such experiment" as const };

/** Each rate's dimensions it can be read in one value of: what the form offers. */
const filters = Object.fromEntries(
  experimentRates.map((rate) => [rate, filtersOf(rate)]),
) as Record<ExperimentRate, Dimension[]>;

/**
 * A project's changes and the questions asked of them, under
 * `/api/projects/:slug/changes`: added by hand here, or recorded by Piggy
 * itself (a listing version marked live). Each experiment's answer is
 * `@piggy/metrics`' `compare`, computed here on the server.
 */
export const changeRoutes = ({ db, imports }: Services) =>
  new Hono<AppEnv>()
    .get("/:slug/changes", valid("param", ProjectParam), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      return c.json({
        changes: await changesOf({ db, imports }, project.id),
        filters,
        /** Below this many in its denominator, a side is too few to read. */
        minReadable: MIN_READABLE,
      });
    })
    .post("/:slug/changes", valid("param", ProjectParam), valid("json", NewChange), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      return c.json({ change: await changes.create(db, project.id, c.req.valid("json")) }, 201);
    })
    .delete("/:slug/changes/:id", valid("param", ItemParam), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projects.bySlug(db, slug);
      if (!project) return c.json(noProject, 404);
      const removal = await changes.remove(db, project.id, id);
      if ("removed" in removal) return c.json({ change: removal.removed });
      if ("refused" in removal) {
        return c.json(
          { error: "refused" as const, reason: "Remove its experiments first." as const },
          409,
        );
      }
      return c.json(noChange, 404);
    })
    .post(
      "/:slug/changes/:id/experiments",
      valid("param", ItemParam),
      valid("json", NewExperiment),
      async (c) => {
        const { slug, id } = c.req.valid("param");
        const project = await projects.bySlug(db, slug);
        if (!project) return c.json(noProject, 404);
        const change = await changes.get(db, project.id, id);
        if (!change) return c.json(noChange, 404);
        const asked = c.req.valid("json");
        if (asked.filter && !filters[asked.rate].includes(asked.filter.dim)) {
          return invalid(c, [
            { field: "filter.dim", message: `this rate can't be read by ${asked.filter.dim}` },
          ]);
        }
        return c.json(
          { experiment: await changes.addExperiment(db, project.id, change.id, asked) },
          201,
        );
      },
    )
    .delete("/:slug/experiments/:id", valid("param", ItemParam), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projects.bySlug(db, slug);
      if (!project) return c.json(noProject, 404);
      const removed = await changes.removeExperiment(db, project.id, id);
      return removed ? c.json({ experiment: removed }) : c.json(noExperiment, 404);
    });
