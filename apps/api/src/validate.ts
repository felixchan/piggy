import { zValidator } from "@hono/zod-validator";
import type { Context } from "hono";
import type { ValidationTargets } from "hono/types";
import type { z } from "zod";

export interface Issue {
  /** The field, as a dotted path: `input.country`, `inputs.2.term`. */
  field: string;
  message: string;
}

/** Any zod error, classic or core: all that is read is each issue's path and message. */
interface Issues {
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
}

export const issuesOf = (error: Issues, prefix: (string | number)[] = []): Issue[] =>
  error.issues.map((issue) => ({
    field: [...prefix, ...issue.path].map(String).join(".") || "(body)",
    message: issue.message,
  }));

export const invalid = (c: Context, issues: Issue[]) =>
  c.json({ error: "invalid" as const, issues }, 400);

/** zod through `@hono/zod-validator`, answering a bad request with the fields it names. */
export const valid = <T extends z.ZodType, Target extends keyof ValidationTargets>(
  target: Target,
  schema: T,
) =>
  zValidator(target, schema, (result, c) => {
    if (!result.success) return invalid(c, issuesOf(result.error));
  });

/** Checks a value against a tool's own input schema, naming fields under `prefix`. */
export const parseWith = <T>(
  schema: z.ZodType<T>,
  value: unknown,
  prefix: (string | number)[],
): { ok: true; value: T } | { ok: false; issues: Issue[] } => {
  const result = schema.safeParse(value);
  return result.success
    ? { ok: true, value: result.data }
    : { ok: false, issues: issuesOf(result.error, prefix) };
};
