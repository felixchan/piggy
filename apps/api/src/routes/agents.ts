import { Slug } from "@piggy/core";
import { actions, agents, projects } from "@piggy/db";
import { AgentChanges, NewAgent } from "@piggy/door";
import { Hono } from "hono";
import { z } from "zod";
import { capsOf } from "../door/caps.ts";
import type { AppEnv, Services } from "../services.ts";
import { invalid, valid } from "../validate.ts";
import { agentView, makeAgent, replaceKey, revokeAgent, updateAgent } from "../work/agents.ts";

const NameParam = z.object({ name: Slug });
const noAgent = { error: "no such agent" as const };

/**
 * The agents, under `/api/agents`: made, re-keyed and revoked by the owner.
 * Making one or replacing its key is the one answer that carries the key,
 * once, beside the door's address to give the agent.
 */
export const agentRoutes = (services: Services) => {
  const { db, doorUrl } = services;
  /** Each project slug that isn't one, as the field it is in. */
  const unknownProjects = async (slugs: readonly string[]) => {
    const known = new Set((await projects.list(db)).map((project) => project.slug));
    return slugs.flatMap((slug, index) =>
      known.has(slug) ? [] : [{ field: `projects.${index}`, message: "no such project" }],
    );
  };
  return new Hono<AppEnv>()
    .get("/", async (c) => {
      const all = await agents.list(db);
      return c.json({
        agents: await Promise.all(
          all.map(async (agent) => ({ ...agentView(agent), today: await capsOf(db, agent) })),
        ),
      });
    })
    .post("/", valid("json", NewAgent), async (c) => {
      const values = c.req.valid("json");
      const unknown = await unknownProjects(values.projects);
      if (unknown.length > 0) return invalid(c, unknown);
      const made = await makeAgent(services, values);
      if (!made) {
        return c.json(
          { error: "invalid" as const, issues: [{ field: "name", message: "already taken" }] },
          409,
        );
      }
      return c.json({ ...made, address: doorUrl }, 201);
    })
    .get("/:name", valid("param", NameParam), async (c) => {
      const agent = await agents.byName(db, c.req.valid("param").name);
      if (!agent) return c.json(noAgent, 404);
      return c.json({
        agent: { ...agentView(agent), today: await capsOf(db, agent) },
        actions: await actions.ofAgent(db, agent.id),
      });
    })
    .patch("/:name", valid("param", NameParam), valid("json", AgentChanges), async (c) => {
      const changes = c.req.valid("json");
      const unknown = await unknownProjects(changes.projects ?? []);
      if (unknown.length > 0) return invalid(c, unknown);
      const agent = await updateAgent(services, c.req.valid("param").name, changes);
      return agent ? c.json({ agent }) : c.json(noAgent, 404);
    })
    .post("/:name/key", valid("param", NameParam), async (c) => {
      const keyed = await replaceKey(services, c.req.valid("param").name);
      return keyed ? c.json({ ...keyed, address: doorUrl }) : c.json(noAgent, 404);
    })
    .post("/:name/revoke", valid("param", NameParam), async (c) => {
      const agent = await revokeAgent(services, c.req.valid("param").name);
      return agent ? c.json({ agent }) : c.json(noAgent, 404);
    });
};
