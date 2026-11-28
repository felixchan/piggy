import { z } from "zod";
import { NO_PROJECT, Slug } from "./project.ts";
import { Storefront } from "./storefront.ts";

export const runStatuses = ["queued", "running", "succeeded", "failed"] as const;
export const RunStatus = z.enum(runStatuses);
export type RunStatus = z.infer<typeof RunStatus>;

export const runTriggers = ["manual", "watch"] as const;
export const RunTrigger = z.enum(runTriggers);
export type RunTrigger = z.infer<typeof RunTrigger>;

/** Whether a run can still change: the console polls while it is. */
export const runIsActive: Record<RunStatus, boolean> = {
  queued: true,
  running: true,
  succeeded: false,
  failed: false,
};

/** `POST /api/runs`. The input is checked against the tool's own schema. */
export const NewRun = z.object({
  toolId: z.string().min(1),
  input: z.unknown(),
  projectId: z.uuid().optional(),
});
export type NewRun = z.infer<typeof NewRun>;

/** `PATCH /api/runs/:id`: filing a run into a project later. */
export const FileRun = z.object({ projectId: z.uuid() });

export const RunQuery = z.object({
  tool: z.string().min(1).optional(),
  /** A project's slug, or `none` for runs filed nowhere. */
  project: z.union([Slug, z.literal(NO_PROJECT)]).optional(),
  status: RunStatus.optional(),
  /** Text searched in the run's input. */
  q: z.string().trim().min(1).optional(),
  /** The `queued_at|id` of the last run on the previous page. */
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type RunQuery = z.infer<typeof RunQuery>;

/**
 * `GET /api/runs/latest`: a tool's latest succeeded run for one term in one
 * country, whatever its other inputs.
 */
export const LatestRunQuery = z.object({
  tool: z.string().min(1),
  term: z.string().trim().min(1),
  country: Storefront,
});
export type LatestRunQuery = z.infer<typeof LatestRunQuery>;
