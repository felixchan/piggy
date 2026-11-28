import type { AnyTool, Log } from "@piggy/core";
import { type Database, type RunJob, runs } from "@piggy/db";
import { describeError } from "@piggy/secrets";

export interface ExecuteDeps {
  db: Database;
  fetch: typeof fetch;
  getTool: (id: string) => AnyTool | undefined;
  log: Log;
}

/**
 * One attempt at one run: running, then the tool's checked output stored as
 * succeeded. A throw records the error and goes back to the queue, which
 * retries it; only the last attempt marks the run failed.
 */
export const executeRun =
  ({ db, fetch, getTool, log }: ExecuteDeps) =>
  async (job: RunJob): Promise<void> => {
    const run = await runs.start(db, job.runId);
    if (!run) return log("no such run", { runId: job.runId });
    const ctx = {
      fetch,
      signal: job.signal,
      log: (message: string, data?: Record<string, unknown>) =>
        log(message, { runId: run.id, ...data }),
    };
    try {
      const tool = getTool(run.toolId);
      if (!tool) throw new Error(`no tool "${run.toolId}" in the registry`);
      const output = tool.output.parse(await tool.run(tool.input.parse(run.input), ctx));
      await runs.succeed(db, run.id, output);
      log("run succeeded", { runId: run.id, attempt: job.attempt });
    } catch (error) {
      const settle = job.lastAttempt ? runs.fail : runs.retrying;
      await settle(db, run.id, describeError(error));
      log(job.lastAttempt ? "run failed" : "attempt failed, retrying", {
        runId: run.id,
        attempt: job.attempt,
        error: describeError(error),
      });
      throw error;
    }
  };
