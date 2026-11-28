import { type Proposal, proposals } from "@piggy/db";
import { Decision } from "@piggy/door";
import { Hono } from "hono";
import { z } from "zod";
import { getProposalKind } from "../proposals/index.ts";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";
import { namesOf } from "../work/names.ts";
import { approve, decline, refusedBecause } from "../work/proposals.ts";

const IdParam = z.object({ id: z.uuid() });
const noProposal = { error: "no such proposal" as const };

/**
 * The proposals, under `/api/proposals`: what waits on the owner, and what they
 * decided. Approving and declining are the owner's alone, from here; approving runs
 * the kind's `apply` (`work/proposals.ts`).
 */
export const proposalRoutes = (services: Services) => {
  const { db } = services;
  const shown = async (rows: Proposal[]) => {
    const names = await namesOf(db);
    return rows.map((row) => ({
      ...row,
      kindTitle: getProposalKind(row.kind)?.title ?? row.kind,
      agent: names.agent(row.proposedBy),
      project: names.project(row.projectId),
    }));
  };
  const refused = (status: Exclude<Proposal["status"], "waiting">) => ({
    error: "refused" as const,
    reason: refusedBecause(status),
  });
  return new Hono<AppEnv>()
    .get("/", async (c) => c.json({ proposals: await shown(await proposals.list(db)) }))
    .get("/count", async (c) => c.json({ waiting: await proposals.waiting(db) }))
    .post("/:id/approve", valid("param", IdParam), valid("json", Decision), async (c) => {
      const approval = await approve(services, c.req.valid("param").id, c.req.valid("json"));
      if ("missing" in approval) return c.json(noProposal, 404);
      if ("invalid" in approval) {
        return c.json({ error: "invalid" as const, reason: approval.invalid }, 400);
      }
      if ("refused" in approval) return c.json(refused(approval.refused), 409);
      const [proposal] = await shown(["failed" in approval ? approval.failed : approval.decided]);
      return c.json({ proposal });
    })
    .post("/:id/decline", valid("param", IdParam), valid("json", Decision), async (c) => {
      const decided = await decline(services, c.req.valid("param").id, c.req.valid("json"));
      if ("missing" in decided) return c.json(noProposal, 404);
      if ("refused" in decided) return c.json(refused(decided.refused), 409);
      const [proposal] = await shown([decided.decided]);
      return c.json({ proposal });
    });
};
