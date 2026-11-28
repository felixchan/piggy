import { inputKey, type RunTrigger } from "@piggy/core";
import type { Database } from "./client.ts";
import * as imports from "./imports.ts";
import type { Queue } from "./queue.ts";
import * as runs from "./runs.ts";

export interface RunRequest {
  /** Already valid for the tool's input schema. */
  input: unknown;
  trigger: RunTrigger;
  projectId: string | null;
  watchId: string | null;
}

/**
 * Records runs as queued and sends one job each. The one way a run begins,
 * whether by hand or by a watch. The runs of one call share a `queued_at`,
 * which is what makes them one firing.
 */
export const enqueueRuns = async (
  db: Database,
  queue: Pick<Queue, "sendRuns">,
  tool: { id: string; version: number },
  requests: readonly RunRequest[],
): Promise<runs.Run[]> => {
  const queuedAt = new Date();
  const rows = await Promise.all(
    requests.map(async (request) => ({
      ...request,
      toolId: tool.id,
      toolVersion: tool.version,
      inputKey: await inputKey(tool, request.input),
      queuedAt,
    })),
  );
  const created = await runs.insert(db, rows);
  await queue.sendRuns(created.map((run) => run.id));
  return created;
};

/**
 * Records an import as queued and sends its job: the one way an import the
 * worker runs begins, by hand or by the daily schedule.
 */
export const enqueueImport = async (
  db: Database,
  queue: Pick<Queue, "sendImport">,
  request: imports.ImportRequest,
): Promise<imports.Import> => {
  const created = await imports.create(db, request);
  await queue.sendImport(created.id);
  return created;
};
