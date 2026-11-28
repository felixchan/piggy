import { Day, dayOf, Storefront } from "@piggy/core";
import { moments, type Project, projects } from "@piggy/db";
import { filterMoments, icsOf, MomentKind, NewMoment } from "@piggy/tool-moments";
import { projectCalendar } from "@piggy/tool-moments/calendar";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";

const ProjectParam = z.object({ slug: z.string().min(1) });
const MomentParam = ProjectParam.extend({ id: z.uuid() });

/** The page's window starts on `from`, the console's today; left out, today in UTC. */
const Window = z.object({ from: Day.optional() });
/** The `.ics` holds what the page shows: the same window, narrowed the same way. */
const Export = Window.extend({ country: Storefront.optional(), kind: MomentKind.optional() });

const noProject = { error: "no such project" as const };
const noMoment = { error: "no such date" as const };

/**
 * A project's Moments, under `/api/projects/:slug/moments`: the library's
 * moments in each of its countries, on its subjects, with its own dates
 * from the `moment` table, which the owner adds by hand.
 */
export const momentRoutes = ({ db }: Services) => {
  const calendarOf = async (project: Project, from: Day | undefined) => {
    const dates = await moments.list(db, project.id);
    return {
      dates,
      ...projectCalendar({ context: project.context, dates, from: from ?? dayOf(new Date()) }),
    };
  };

  return new Hono<AppEnv>()
    .get("/:slug/moments", valid("param", ProjectParam), valid("query", Window), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      return c.json(await calendarOf(project, c.req.valid("query").from));
    })
    .post("/:slug/moments", valid("param", ProjectParam), valid("json", NewMoment), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      return c.json({ moment: await moments.create(db, project.id, c.req.valid("json")) }, 201);
    })
    .delete("/:slug/moments/:id", valid("param", MomentParam), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projects.bySlug(db, slug);
      if (!project) return c.json(noProject, 404);
      const removed = await moments.remove(db, project.id, id);
      return removed ? c.json({ moment: removed }) : c.json(noMoment, 404);
    })
    .get("/:slug/moments.ics", valid("param", ProjectParam), valid("query", Export), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      const { from, ...filter } = c.req.valid("query");
      const calendar = await calendarOf(project, from);
      const text = icsOf({
        name: `${project.name} · Moments`,
        moments: filterMoments(calendar.moments, filter),
        stamp: new Date(),
      });
      return c.body(text, 200, {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": `attachment; filename="${project.slug}-moments.ics"`,
      });
    });
};
