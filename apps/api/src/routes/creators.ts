import { offerCodes } from "@piggy/connector-app-store-connect";
import { getPayoutProvider } from "@piggy/connectors";
import { currencyOf } from "@piggy/core";
import { CreatorStage, ProgramUpdate, programCurrencyRefusal } from "@piggy/creators";
import { codes, creators, projects, connections as stored } from "@piggy/db";
import { describeError } from "@piggy/secrets";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";
import { creatorList, creatorPage, programView, retry } from "../work/creators.ts";
import { emailInvitation, invitationView } from "../work/invitations.ts";
import { ownerDid } from "../work/log.ts";
import { creatorPayouts } from "../work/payouts.ts";

const ProjectParam = z.object({ slug: z.string().min(1) });
const CreatorParam = ProjectParam.extend({ id: z.uuid() });
const CodeParam = ProjectParam.extend({ id: z.uuid() });
const StageQuery = z.object({ stage: CreatorStage.optional() });

const noProject = { error: "no such project" as const };
const noCreator = { error: "no such creator" as const };
const noCode = { error: "no such code" as const };

/** What the plan picker answers: the app's subscriptions, or why it can't read them. */
type Plans =
  | { plans: { id: string; productId: string; name: string; period: string | null }[] }
  | { reason: string };

/**
 * A project's creators, under `/api/projects/:slug/creators`: the
 * pipeline, a creator's page, the program's settings, its offer and the
 * plan it opens, and the owner's Retry of a failed offer or code. Nothing is
 * made or ended at Apple here: the route moves a status, and the worker
 * does the rest.
 */
export const creatorRoutes = (services: Services) => {
  const { db, connections, fetch, queue } = services;
  const projectOf = (slug: string) => projects.bySlug(db, slug);

  /** The app's subscriptions, read from App Store Connect through the project's connection. */
  const plansOf = async (projectId: string): Promise<Plans> => {
    const connection = await stored.get(db, projectId, "app-store-connect");
    if (!connection?.hasSecret) return { reason: "Connect App Store Connect to pick a plan." };
    try {
      const { settings, secret } = await connections.openConnection(projectId, "app-store-connect");
      if (!settings.appId) return { reason: "Set the app id on App Store Connect's connection." };
      const client = offerCodes({ settings, secret, fetch, signal: AbortSignal.timeout(20_000) });
      return { plans: await client.subscriptions(settings.appId) };
    } catch (error) {
      return { reason: describeError(error) };
    }
  };

  /** A retry, logged as the owner's: why it was refused, or null, and the worker asked on. */
  const retried = async (
    projectId: string,
    tool: string,
    ref: string,
    moved: object | { refused: string },
  ): Promise<string | null> => {
    const refused = "refused" in moved ? moved.refused : null;
    await ownerDid(db, {
      tool,
      projectId,
      input: { id: ref },
      outcome: refused === null ? "ok" : "refused",
      reason: refused,
      ref,
    });
    if (refused === null) await queue.sendCodes(projectId);
    return refused;
  };

  return new Hono<AppEnv>()
    .get("/:slug/creators/program", valid("param", ProjectParam), async (c) => {
      const project = await projectOf(c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      return c.json(await programView(db, project));
    })
    .patch(
      "/:slug/creators/program",
      valid("param", ProjectParam),
      valid("json", ProgramUpdate),
      async (c) => {
        const project = await projectOf(c.req.valid("param").slug);
        if (!project) return c.json(noProject, 404);
        const changes = c.req.valid("json");
        const refused =
          (changes.payoutProvider !== undefined &&
            getPayoutProvider(changes.payoutProvider) === undefined &&
            `Piggy knows no payout provider "${changes.payoutProvider}"`) ||
          (changes.enabled === true && programCurrencyRefusal(currencyOf(project.context)));
        if (refused) {
          await ownerDid(db, {
            tool: "program.update",
            projectId: project.id,
            input: changes,
            outcome: "refused",
            reason: refused,
            ref: project.id,
          });
          return c.json({ error: "refused" as const, reason: refused }, 409);
        }
        await creators.updateProgram(db, project.id, project.context.countries, changes);
        await ownerDid(db, {
          tool: "program.update",
          projectId: project.id,
          input: changes,
          outcome: "ok",
          ref: project.id,
        });
        // Turned on, or a plan picked: the offer and what waited may be made now.
        await queue.sendCodes(project.id);
        return c.json(await programView(db, project));
      },
    )
    .get("/:slug/creators/program/plans", valid("param", ProjectParam), async (c) => {
      const project = await projectOf(c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      return c.json(await plansOf(project.id));
    })
    .get("/:slug/creators", valid("param", ProjectParam), valid("query", StageQuery), async (c) => {
      const project = await projectOf(c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      const { stage } = c.req.valid("query");
      return c.json({
        creators: await creatorList(db, project, stage === undefined ? undefined : [stage]),
      });
    })
    .get("/:slug/creators/:id", valid("param", CreatorParam), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projectOf(slug);
      if (!project) return c.json(noProject, 404);
      const page = await creatorPage(db, project, id);
      if (!page) return c.json(noCreator, 404);
      const running = page.deal?.status === "ended" ? null : page.deal;
      return c.json({
        ...page,
        payouts: await creatorPayouts(db, project, page.creator, services.zone),
        invitation: await invitationView(db, services, project, running),
      });
    })
    .post("/:slug/creators/:id/invitation", valid("param", CreatorParam), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projectOf(slug);
      if (!project) return c.json(noProject, 404);
      const sent = await emailInvitation(services, project, id);
      await ownerDid(db, {
        tool: "invitation.email",
        projectId: project.id,
        input: { id },
        outcome: "refused" in sent ? "refused" : "ok",
        reason: "refused" in sent ? sent.refused : null,
        ref: id,
      });
      if ("refused" in sent)
        return c.json({ error: "refused" as const, reason: sent.refused }, 409);
      return c.json(sent);
    })
    .post("/:slug/creators/program/offer/retry", valid("param", ProjectParam), async (c) => {
      const project = await projectOf(c.req.valid("param").slug);
      if (!project) return c.json(noProject, 404);
      const refused = await retried(
        project.id,
        "offer.retry",
        project.id,
        await retry.offer(db, project.id),
      );
      if (refused !== null) return c.json({ error: "refused" as const, reason: refused }, 409);
      return c.json({ retried: true as const });
    })
    .post("/:slug/creators/codes/:id/retry", valid("param", CodeParam), async (c) => {
      const { slug, id } = c.req.valid("param");
      const project = await projectOf(slug);
      if (!project) return c.json(noProject, 404);
      const code = await codes.ofProject(db, project.id, id);
      if (!code) return c.json(noCode, 404);
      const refused = await retried(project.id, "codes.retry", id, await retry.code(db, code));
      if (refused !== null) return c.json({ error: "refused" as const, reason: refused }, 409);
      return c.json({ retried: true as const });
    });
};
