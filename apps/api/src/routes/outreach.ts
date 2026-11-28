import { projects } from "@piggy/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";
import { ownerDid } from "../work/log.ts";
import { outreachView, threadPage, unpauseMailbox } from "../work/outreach.ts";

const ProjectParam = z.object({ slug: z.string().min(1) });
const ThreadParam = ProjectParam.extend({ id: z.uuid() });

const noProject = { error: "no such project" as const };
const noThread = { error: "no such thread" as const };

/**
 * A project's outreach, under `/api/projects/:slug/outreach`: the page
 * (today against the cap, the mailbox, the queue, the threads, the
 * suppressions), a thread, and Unpause. Nothing is sent from here: every
 * message is an agent's, through the send rules.
 */
export const outreachRoutes = ({ db }: Services) =>
  new Hono<AppEnv>()
    .get("/:slug/outreach", valid("param", ProjectParam), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      return c.json(await outreachView(db, project));
    })
    .get("/:slug/outreach/threads/:id", valid("param", ThreadParam), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projects.bySlug(db, slug);
      if (!project) return c.json(noProject, 404);
      const page = await threadPage(db, project, id);
      return page ? c.json(page) : c.json(noThread, 404);
    })
    .post("/:slug/outreach/unpause", valid("param", ProjectParam), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      const done = await unpauseMailbox(db, project.id);
      await ownerDid(db, {
        tool: "outreach.unpause",
        projectId: project.id,
        input: {},
        outcome: "refused" in done ? "refused" : "ok",
        reason: "refused" in done ? done.refused : null,
        ref: project.id,
      });
      return "refused" in done
        ? c.json({ error: "refused" as const, reason: done.refused }, 409)
        : c.json(done);
    });
