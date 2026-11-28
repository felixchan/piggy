import { StreamableHTTPTransport } from "@hono/mcp";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { dayOf } from "@piggy/core";
import { type Agent, actions, agents, projects } from "@piggy/db";
import { Hono } from "hono";
import { z } from "zod";
import type { Services } from "../services.ts";
import { callDoorTool } from "./call.ts";
import { bearerOf, hashKey } from "./keys.ts";
import { fromPlaybookUri, playbookFiles, readPlaybook } from "./playbooks.ts";
import { doorToolsFor } from "./registry.ts";
import type { DoorTool } from "./tool.ts";

interface DoorEnv {
  Variables: { agent: Agent };
}

/** A JSON Schema as MCP lists it: an object, without zod's `$schema` line. */
const schemaOf = (schema: z.ZodType, io: "input" | "output") => {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { io });
  return json as Tool["inputSchema"];
};

/** A door tool as an agent's list shows it. */
const listed = (tool: DoorTool): Tool => ({
  name: tool.name,
  title: tool.title,
  description: tool.description,
  inputSchema: schemaOf(tool.accepts, "input"),
  outputSchema: schemaOf(tool.output, "output"),
  annotations: { title: tool.title, ...tool.annotations, openWorldHint: false },
});

const INSTRUCTIONS =
  "Piggy, the distribution platform. Read what it knows, run its research tools, take the tasks the owner leaves, and propose anything with a consequence: the owner approves or declines each proposal. Every write takes an idempotencyKey; door.whoami says what this key may do and each cap's use today. Each project's playbook is a resource (playbook://<project>/<file>), and playbook.read: read it before writing to a creator.";

/** MCP's code for a resource it doesn't have (the spec's "Resource not found"). */
const RESOURCE_NOT_FOUND = -32002;

/** The projects an agent may reach: its list's, or every one. */
const reachable = async (services: Services, agent: Agent) => {
  const [all, ids] = await Promise.all([
    projects.list(services.db),
    agents.reach(services.db, agent),
  ]);
  return all.filter((project) => ids === undefined || ids.includes(project.id));
};

/** A read of the playbook's resources, counted with the door's reads, by day. */
const countResourceRead = (services: Services, agent: Agent, method: string) =>
  actions.countRead(services.db, { agentId: agent.id, tool: method, day: dayOf(new Date()) });

/**
 * The MCP server one agent speaks to, for one request: it lists only the
 * door tools the agent's scopes open, and calls each through the one path,
 * `callDoorTool`; and it serves the playbooks of the projects the agent may
 * reach as resources, read-only.
 */
const serverFor = (services: Services, agent: Agent) => {
  const server = new Server(
    { name: "piggy", title: "Piggy", version: "0.1.0" },
    {
      capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
      instructions: INSTRUCTIONS,
    },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: doorToolsFor(agent.scopes).map(listed),
  }));
  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    await countResourceRead(services, agent, "resources/list");
    const files = await Promise.all(
      (await reachable(services, agent)).map(async (project) =>
        (await playbookFiles(services.playbooks, project.slug)).map((file) => ({
          uri: file.uri,
          name: `${project.slug}/${file.file}`,
          title: `${project.name}: ${file.title}`,
          mimeType: "text/markdown",
        })),
      ),
    );
    return { resources: files.flat() };
  });
  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    await countResourceRead(services, agent, "resources/read");
    const named = fromPlaybookUri(params.uri);
    const project = named && (await reachable(services, agent)).find((p) => p.slug === named.slug);
    const text =
      named && project && (await readPlaybook(services.playbooks, project.slug, named.file));
    if (text === undefined || text === null || !project) {
      throw new McpError(RESOURCE_NOT_FOUND, `no resource ${params.uri} this agent may read`);
    }
    return { contents: [{ uri: params.uri, mimeType: "text/markdown", text }] };
  });
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const result = await callDoorTool(services, agent, params.name, params.arguments);
    return result.ok
      ? {
          content: [{ type: "text", text: JSON.stringify(result.output) }],
          structuredContent: result.output,
        }
      : { content: [{ type: "text", text: result.reason }], isError: true };
  });
  return server;
};

/**
 * The door, `/mcp`: MCP's Streamable HTTP transport, stateless, outside the
 * owner's session. A request without a live agent's key in
 * `Authorization: Bearer <key>` gets 401 and never reaches the server; a
 * request with one marks the agent seen. Each POST gets a server of its
 * own, answered as JSON; with no sessions kept, there is no stream to open
 * by GET and none to end by DELETE.
 */
export const doorRoutes = (services: Services) =>
  new Hono<DoorEnv>()
    .onError((error, c) => {
      services.log("door request failed", { method: c.req.method, error });
      return c.json({ error: "internal" as const }, 500);
    })
    .use(async (c, next) => {
      const key = bearerOf(c.req.header("authorization"));
      const agent =
        key === undefined ? undefined : await agents.byKeyHash(services.db, hashKey(key));
      if (!agent) {
        return c.json(
          { error: "unauthorized" as const, reason: "the key is unknown or revoked" as const },
          401,
        );
      }
      await agents.seen(services.db, agent.id);
      c.set("agent", agent);
      await next();
    })
    .post("/", async (c) => {
      const server = serverFor(services, c.var.agent);
      const transport = new StreamableHTTPTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      await server.connect(transport);
      try {
        return await transport.handleRequest(c);
      } finally {
        await server.close();
      }
    })
    .on(["GET", "DELETE"], "/", (c) =>
      c.json(
        {
          jsonrpc: "2.0" as const,
          error: { code: -32000, message: "Method not allowed: this server keeps no sessions." },
          id: null,
        },
        405,
        { Allow: "POST" },
      ),
    );
