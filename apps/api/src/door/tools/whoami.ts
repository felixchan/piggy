import { scopes } from "@piggy/door";
import { z } from "zod";
import { defineDoorTool, reads } from "../tool.ts";

export const whoami = defineDoorTool({
  name: "door.whoami",
  title: "Who am I",
  description:
    "This agent's name, its scopes and what each allows, the projects it may see (none listed means every project), and each cap's use today.",
  scope: "any",
  input: z.object({}),
  output: z.object({
    name: z.string(),
    title: z.string(),
    scopes: z.array(z.object({ key: z.string(), title: z.string(), allows: z.string() })),
    projects: z.array(z.string()),
    caps: z.array(
      z.object({
        key: z.string(),
        title: z.string(),
        limit: z.number(),
        used: z.number(),
        resetsAt: z.string(),
      }),
    ),
  }),
  annotations: reads,
  run: async (_, { agent, caps }) => ({
    name: agent.name,
    title: agent.title,
    scopes: agent.scopes.map((key) => ({ key, ...scopes[key] })),
    projects: agent.projects,
    caps: await caps(),
  }),
});
