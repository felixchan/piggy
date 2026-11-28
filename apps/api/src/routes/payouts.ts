import { projects } from "@piggy/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";
import { ownerDid } from "../work/log.ts";
import { endDeal, inviteCreator, payoutsPage } from "../work/payouts.ts";

const ProjectParam = z.object({ slug: z.string().min(1) });
const CreatorParam = ProjectParam.extend({ id: z.uuid() });

const noProject = { error: "no such project" as const };

/**
 * A project's payouts, under `/api/projects/:slug`: the Payouts page, and
 * The owner's two hands on a creator, the invite to the payout provider and End deal. Neither
 * calls an outside service: the invite is made by the worker, and an ended
 * offer is switched off by the sweep.
 */
export const payoutRoutes = (services: Services) => {
  const { db, queue } = services;
  const projectOf = (slug: string) => projects.bySlug(db, slug);
  return new Hono<AppEnv>()
    .get("/:slug/payouts", valid("param", ProjectParam), async (c) => {
      const project = await projectOf(c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      return c.json(await payoutsPage(db, project, services.zone));
    })
    .post("/:slug/creators/:id/invite", valid("param", CreatorParam), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projectOf(slug);
      if (!project) return c.json(noProject, 404);
      const invited = await inviteCreator({ db, queue }, project, id);
      await ownerDid(db, {
        tool: "payees.invite",
        projectId: project.id,
        input: { id },
        outcome: "refused" in invited ? "refused" : "ok",
        reason: "refused" in invited ? invited.refused : null,
        ref: id,
      });
      if ("refused" in invited) {
        return c.json({ error: "refused" as const, reason: invited.refused }, 409);
      }
      return c.json({ invited: true as const });
    })
    .post("/:slug/creators/:id/end", valid("param", CreatorParam), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projectOf(slug);
      if (!project) return c.json(noProject, 404);
      const ended = await endDeal({ db, queue }, project, id);
      await ownerDid(db, {
        tool: "deals.end",
        projectId: project.id,
        input: { id },
        outcome: "refused" in ended ? "refused" : "ok",
        reason: "refused" in ended ? ended.refused : null,
        ref: id,
      });
      if ("refused" in ended) {
        return c.json({ error: "refused" as const, reason: ended.refused }, 409);
      }
      return c.json({ creator: ended.creator });
    });
};
