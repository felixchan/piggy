import { enqueueRuns, one, type Run } from "@piggy/db";
import { getTool } from "@piggy/registry";
import { projectExists } from "../routes/lookup.ts";
import type { Services } from "../services.ts";
import { type Issue, parseWith } from "../validate.ts";

export interface RunRequest {
  toolId: string;
  /** Checked here against the tool's own input schema. */
  input: unknown;
  projectId: string | null;
}

/**
 * Starts one run by hand: the tool from the registry, its input checked by
 * the tool's own schema (a refusal names the field, `input.country`), and
 * the project, if any, found. The console's Run and the door's `runs.start`
 * both begin a run here.
 */
export const startRun = async (
  { db, queue }: Pick<Services, "db" | "queue">,
  request: RunRequest,
): Promise<{ run: Run } | { issues: Issue[] }> => {
  const tool = getTool(request.toolId);
  if (!tool) return { issues: [{ field: "toolId", message: "no such tool" }] };
  const input = parseWith(tool.input, request.input, ["input"]);
  if (!input.ok) return { issues: input.issues };
  if (!(await projectExists(db, request.projectId))) {
    return { issues: [{ field: "projectId", message: "no such project" }] };
  }
  const run = one(
    await enqueueRuns(db, queue, tool, [
      { input: input.value, trigger: "manual", projectId: request.projectId, watchId: null },
    ]),
  );
  return { run };
};
