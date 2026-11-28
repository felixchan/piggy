import { capKeys, caps, scopeKeys, scopes } from "@piggy/door";
import { Hono } from "hono";
import { doorTools } from "../door/registry.ts";
import type { DoorTool } from "../door/tool.ts";
import { proposalKinds } from "../proposals/index.ts";
import type { AppEnv, Services } from "../services.ts";

const named = ({ name, title, description }: DoorTool) => ({ name, title, description });

/**
 * `GET /api/door`: what the door is, from its registries alone, for the
 * Agents page: its address, each scope with the door tools it opens, those
 * every agent has, the caps with their defaults, and the proposal kinds.
 */
export const doorInfoRoutes = ({ doorUrl }: Services) =>
  new Hono<AppEnv>().get("/", (c) =>
    c.json({
      address: doorUrl,
      everyAgent: doorTools.filter((tool) => tool.scope === "any").map(named),
      scopes: scopeKeys.map((key) => ({
        key,
        ...scopes[key],
        doorTools: doorTools.filter((tool) => tool.scope === key).map(named),
      })),
      caps: capKeys.map((key) => ({ key, ...caps[key] })),
      proposalKinds: proposalKinds.map(({ kind, title }) => ({ kind, title })),
    }),
  );
