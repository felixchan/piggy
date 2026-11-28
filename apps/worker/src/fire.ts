import type { AnyTool } from "@piggy/core";
import { type Database, enqueueRuns, type FireJob, type Queue, watches } from "@piggy/db";

export interface FireDeps {
  db: Database;
  queue: Pick<Queue, "sendRuns">;
  getTool: (id: string) => AnyTool | undefined;
  log: (message: string, data?: Record<string, unknown>) => void;
}

/** A watch fires: one run per input, filed under the watch's project, each sent as a job. */
export const fireWatch =
  ({ db, queue, getTool, log }: FireDeps) =>
  async ({ watchId }: FireJob): Promise<void> => {
    const watch = await watches.get(db, watchId);
    // Removed or turned off since the schedule came due.
    if (!watch?.enabled) return;
    const tool = getTool(watch.toolId);
    if (!tool) throw new Error(`no tool "${watch.toolId}" in the registry`);
    const made = await enqueueRuns(
      db,
      queue,
      tool,
      watch.inputs.map((input) => ({
        input: tool.input.parse(input),
        trigger: "watch",
        projectId: watch.projectId,
        watchId: watch.id,
      })),
    );
    log("watch fired", { watchId, runs: made.length });
  };
