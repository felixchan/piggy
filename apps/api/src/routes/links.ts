import { DayRange } from "@piggy/core";
import { type Link, ledger, links, type Project, projects } from "@piggy/db";
import {
  appStoreLink,
  campaignToken,
  LinkPatch,
  linkCounts,
  linkMetrics,
  missingParts,
  NewLink,
} from "@piggy/links";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";

const ProjectParam = z.object({ slug: z.string().min(1) });
const LinkParam = ProjectParam.extend({ id: z.uuid() });

const noProject = { error: "no such project" as const };
const noLink = { error: "no such link" as const };

/**
 * A project's links to the App Store, under `/api/projects/:slug/links`.
 * Each link's URL is `@piggy/links`' `appStoreLink` of the project's own
 * App Store id and the App Store Connect connection's provider token; what
 * is still missing is named once, beside them. Its counts are the ledger's
 * campaign facts, by its token.
 */
export const linkRoutes = ({ db, connections }: Services) => {
  /** What every link of a project is made from, and a link as the api shows it. */
  const urlsOf = async (project: Project) => {
    const appId = project.context.appStoreId;
    const { providerToken } = (await connections.settingsOf(project.id, "app-store-connect")) ?? {};
    return {
      missing: missingParts(appId, providerToken),
      shown: (link: Link) => ({
        ...link,
        url: appStoreLink(appId, providerToken, link.campaign).url,
      }),
    };
  };

  return new Hono<AppEnv>()
    .get("/:slug/links", valid("param", ProjectParam), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      const { missing, shown } = await urlsOf(project);
      return c.json({ links: (await links.list(db, project.id)).map(shown), missing });
    })
    .post("/:slug/links", valid("param", ProjectParam), valid("json", NewLink), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      const body = c.req.valid("json");
      const link = await links.create(db, { projectId: project.id, ...body }, (taken) =>
        campaignToken(body.channel, body.name, taken),
      );
      const { shown } = await urlsOf(project);
      return c.json({ link: shown(link) }, 201);
    })
    .get(
      "/:slug/links/counts",
      valid("param", ProjectParam),
      valid("query", DayRange),
      async (c) => {
        const project = await projects.bySlug(db, c.req.valid("param").slug);
        if (!project) return c.json(noProject, 404);
        const window = c.req.valid("query");
        const [live, facts] = await Promise.all([
          links.list(db, project.id),
          ledger.facts(db, project.id, { ...window, metrics: linkMetrics }),
        ]);
        // By token: a token is one link's within its project.
        const counts = linkCounts(
          facts,
          live.map((link) => link.campaign),
        );
        return c.json({ window, counts });
      },
    )
    .patch("/:slug/links/:id", valid("param", LinkParam), valid("json", LinkPatch), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projects.bySlug(db, slug);
      if (!project) return c.json(noProject, 404);
      const link = await links.update(db, project.id, id, c.req.valid("json"));
      if (!link) return c.json(noLink, 404);
      const { shown } = await urlsOf(project);
      return c.json({ link: shown(link) });
    })
    .delete("/:slug/links/:id", valid("param", LinkParam), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projects.bySlug(db, slug);
      if (!project) return c.json(noProject, 404);
      const link = await links.archive(db, project.id, id);
      if (!link) return c.json(noLink, 404);
      const { shown } = await urlsOf(project);
      return c.json({ link: shown(link) });
    })
    .get("/:slug/links.json", valid("param", ProjectParam), async (c) => {
      const project = await projects.bySlug(db, c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      const { missing, shown } = await urlsOf(project);
      return c.json({
        /** For a site's build: each live link's token and URL. */
        links: (await links.list(db, project.id)).map((link) => {
          const { campaign, channel, name, url } = shown(link);
          return { campaign, channel, name, url };
        }),
        missing,
      });
    });
};
