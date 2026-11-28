import type { z } from "zod";
import type { ProjectContext } from "./project.ts";

/** One log line: a message and its fields. Whatever writes it redacts secrets. */
export type Log = (message: string, data?: Record<string, unknown>) => void;

export interface ToolContext {
  /** Injected: the worker passes the gentle fetch, so a tool never floods a host. */
  fetch: typeof fetch;
  signal: AbortSignal;
  log: Log;
}

/** What every request sends as its `User-Agent`, set by the gentle fetch: honest, never a browser's. */
export const USER_AGENT = "Piggy/0.1 (+https://github.com/felixchan/piggy)";

/**
 * One recorded HTTP exchange. The worker replays a tool's recordings when
 * `PIGGY_FETCH=fixtures`, so end-to-end tests never touch the network.
 *
 * A request is answered by the recording at its host and path whose query
 * parameters it carries, and whose `sent` fields its JSON body carries, the
 * most specific first; a recording with neither answers any. Its reply is
 * `body` as JSON, or `text` or `bytes` as they came (a gzipped file), with
 * their content type, and any `headers` (a redirect's `location`).
 */
export type Recording = {
  url: string;
  /**
   * Fields the request's JSON body must carry, each equal to the one given:
   * for an api that takes its question in a POST body, as Search Console's
   * query does, where the address alone can't tell two questions apart.
   */
  sent?: Record<string, unknown>;
  status?: number;
  headers?: Record<string, string>;
} & (
  | { body: unknown; text?: never; bytes?: never; contentType?: never }
  | { text: string; contentType: string; body?: never; bytes?: never }
  | { bytes: Uint8Array<ArrayBuffer>; contentType: string; body?: never; text?: never }
);

/**
 * One capability. It declares its input and output, does its work, and
 * returns a typed result. It never needs a project: `prefill` is how a
 * project's context reaches it, and the tool decides what it reads.
 */
export interface Tool<I, O> {
  id: string;
  /** Bump when the output's shape changes. */
  version: number;
  title: string;
  /** One line, for the tools page. */
  summary: string;
  input: z.ZodType<I>;
  output: z.ZodType<O>;
  prefill?: (context: ProjectContext) => Partial<I>;
  run(input: I, ctx: ToolContext): Promise<O>;
  /** Loaded only when replaying; never part of a live run. */
  recordings?: () => Promise<readonly Recording[]>;
}

/** Any tool, whatever its input and output: what the registry holds. */
export type AnyTool = Tool<unknown, unknown>;

export type ToolInput<T> = T extends Tool<infer I, unknown> ? I : never;
export type ToolOutput<T> = T extends Tool<unknown, infer O> ? O : never;

export const defineTool = <I, O>(tool: Tool<I, O>): Tool<I, O> => tool;
