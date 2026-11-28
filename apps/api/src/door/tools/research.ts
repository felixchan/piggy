import { z } from "zod";
import { startRun } from "../../work/runs.ts";
import { RunOut } from "../outputs.ts";
import { defineDoorTool, ProjectSlug, Refused, writes } from "../tool.ts";

/** One line of what a run's input lacked, by field: zod's own messages. */
const issueLine = (issues: readonly { field: string; message: string }[]) =>
  issues.map((issue) => `${issue.field}: ${issue.message}`).join("; ");

export const runsStart = defineDoorTool({
  name: "runs.start",
  title: "Start a run",
  description:
    "Starts a run of one of Piggy's tools, as the console's Run does, and answers with the queued run; read its result with runs.get. Filed into a project if one is named.",
  scope: "research",
  cap: "runs.start",
  input: z.object({
    tool: z.string().min(1).describe("A tool's id, from tools.list."),
    input: z
      .record(z.string(), z.unknown())
      .describe("The tool's input, checked by its schema from tools.list."),
    project: ProjectSlug.optional(),
  }),
  output: z.object({ run: RunOut }),
  annotations: writes,
  run: async (services, call, { tool, input, project }) => {
    const projectId = project === undefined ? null : (await call.project(project)).id;
    const started = await startRun(services, { toolId: tool, input, projectId });
    if ("issues" in started) throw new Refused(`invalid input: ${issueLine(started.issues)}`);
    call.made(started.run.id);
    return started;
  },
});
