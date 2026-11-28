import { Day, RunStatus } from "@piggy/core";
import { projects, runs } from "@piggy/db";
import { cohortAnchorKeys, cohortGrains } from "@piggy/metrics";
import { tools } from "@piggy/registry";
import { z } from "zod";
import { changesOf } from "../../work/changes.ts";
import { numbersOf } from "../../work/numbers.ts";
import { describeTool } from "../../work/tools.ts";
import { ChangeOut, NumbersOut, ProjectOut, RunOut, RunWithOutputOut } from "../outputs.ts";
import { defineDoorTool, ProjectSlug, Refused, reads } from "../tool.ts";

const OneProject = z.object({ project: ProjectSlug });

export const projectsList = defineDoorTool({
  name: "projects.list",
  title: "Projects",
  description: "The projects this agent may see, each with its context.",
  scope: "read",
  input: z.object({}),
  output: z.object({ projects: z.array(ProjectOut) }),
  annotations: reads,
  run: async ({ db }, { reach }) => {
    const within = await reach();
    const all = await projects.list(db);
    return {
      projects: within === undefined ? all : all.filter((project) => within.includes(project.id)),
    };
  },
});

export const projectGet = defineDoorTool({
  name: "project.get",
  title: "A project",
  description:
    "One project's context: its countries, App Store id, competitors, terms and subjects.",
  scope: "read",
  input: OneProject,
  output: z.object({ project: ProjectOut }),
  annotations: reads,
  run: async (_, call, { project }) => ({ project: await call.project(project) }),
});

export const numbersRead = defineDoorTool({
  name: "numbers.read",
  title: "A project's numbers",
  description:
    "A project's summary for a window of days, as the Numbers page reads it: the funnel, subscriptions at the window's end, the cohorts, the campaigns, and each source's freshness. Every number carries its definition's key.",
  scope: "read",
  input: OneProject.extend({
    from: Day.describe("The window's first day, YYYY-MM-DD."),
    until: Day.describe("The window's last day, YYYY-MM-DD."),
    grain: z.enum(cohortGrains).default("week").describe("The cohorts' grain."),
    cohort: z.enum(cohortAnchorKeys).default("trial_started").describe("What starts a cohort."),
    sandbox: z.boolean().default(false).describe("Count sandbox events too."),
  }),
  output: z.object({ numbers: NumbersOut }),
  annotations: reads,
  run: async (services, call, { project, ...query }) => {
    if (query.from > query.until) throw new Refused("from comes before until");
    return { numbers: await numbersOf(services, await call.project(project), query) };
  },
});

export const changesList = defineDoorTool({
  name: "changes.list",
  title: "A project's changes",
  description:
    "A project's changes, newest first: what was done that could move its numbers, each with the questions asked of it and their answers.",
  scope: "read",
  input: OneProject,
  output: z.object({ changes: z.array(ChangeOut) }),
  annotations: reads,
  run: async (services, call, { project }) => ({
    changes: await changesOf(services, (await call.project(project)).id),
  }),
});

export const toolsList = defineDoorTool({
  name: "tools.list",
  title: "Piggy's tools",
  description:
    "Piggy's research tools, each with its id, what it does, and the JSON Schema of its input, for runs.start.",
  scope: "read",
  input: z.object({}),
  output: z.object({
    tools: z.array(
      z.object({
        id: z.string(),
        version: z.number(),
        title: z.string(),
        summary: z.string(),
        input: z.record(z.string(), z.unknown()),
      }),
    ),
  }),
  annotations: reads,
  run: async () => ({
    tools: tools.map((tool) => {
      const { prefill: _, ...described } = describeTool(tool, undefined);
      return { ...described, input: z.toJSONSchema(tool.input, { io: "input" }) };
    }),
  }),
});

export const runsGet = defineDoorTool({
  name: "runs.get",
  title: "A run",
  description:
    "One run of a Piggy tool: its input, its status, and what it found or why it failed.",
  scope: "read",
  input: z.object({ id: z.uuid() }),
  output: z.object({ run: RunWithOutputOut }),
  annotations: reads,
  run: async ({ db }, { reach }, { id }) => {
    const [run, within] = await Promise.all([runs.get(db, id), reach()]);
    const seen =
      run && (run.projectId === null || within === undefined || within.includes(run.projectId));
    if (!seen) throw new Refused("no such run");
    return { run };
  },
});

export const runsList = defineDoorTool({
  name: "runs.list",
  title: "Runs",
  description:
    "Runs of Piggy's tools, newest first: of one tool, in one project, or of one status.",
  scope: "read",
  input: z.object({
    tool: z.string().min(1).optional().describe("A tool's id, from tools.list."),
    project: ProjectSlug.optional(),
    status: RunStatus.optional(),
    limit: z.number().int().min(1).max(50).default(20),
  }),
  output: z.object({ runs: z.array(RunOut) }),
  annotations: reads,
  run: async ({ db }, call, { tool, project, status, limit }) => {
    const projectId = project === undefined ? undefined : (await call.project(project)).id;
    const page = await runs.list(db, {
      toolId: tool,
      projectId,
      status,
      reach: await call.reach(),
      limit,
    });
    return { runs: page.runs };
  },
});
