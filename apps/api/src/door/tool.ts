import type { ProjectContext, ProjectHue } from "@piggy/core";
import type { Agent } from "@piggy/db";
import { type CapKey, IdempotencyKey, type ScopeKey } from "@piggy/door";
import { z } from "zod";
import type { Services } from "../services.ts";

/** A refusal a door tool gives: one plain line, to the agent and into the log. */
export class Refused extends Error {
  override name = "Refused";
}

/** A project as the door shows it. */
export interface DoorProject {
  id: string;
  slug: string;
  name: string;
  hue: ProjectHue;
  context: ProjectContext;
}

/** One cap's use today: its limit for this agent, the calls counted, and when it resets. */
export interface CapUse {
  key: CapKey;
  title: string;
  limit: number;
  used: number;
  resetsAt: string;
}

/**
 * What a door tool is given about the call beside its input: the agent,
 * and the ways to reach a project, which enforce the agent's own list and
 * name the project in the log.
 */
export interface DoorCall {
  agent: Agent;
  /**
   * One of the agent's projects by slug; refused alike whether it doesn't
   * exist or isn't the agent's, so a project outside its list is never read.
   */
  project: (slug: string) => Promise<DoorProject>;
  /** The ids of the projects the agent may reach, or undefined for every project. */
  reach: () => Promise<string[] | undefined>;
  /** Names what the call made or touched, for the log's `ref`. */
  made: (ref: string) => void;
  /** Each cap's use today. */
  caps: () => Promise<CapUse[]>;
}

/** MCP's hints: a door tool never destroys, and says whether it reads and whether a retry repeats. */
export interface DoorAnnotations {
  readOnlyHint: boolean;
  destructiveHint: false;
  idempotentHint: boolean;
}

type ObjectSchema = z.ZodObject;

export interface DoorToolSpec<I extends ObjectSchema, O extends ObjectSchema> {
  /** `projects.list`, `runs.start`. */
  name: string;
  title: string;
  /** What it does, for the agent reading the list. */
  description: string;
  /** The scope that opens it, or `any` for every agent. */
  scope: ScopeKey | "any";
  /** The cap its successful calls count against. */
  cap?: CapKey;
  input: I;
  /** Sent as the call's structured output, and as JSON text. */
  output: O;
  annotations: DoorAnnotations;
  run: (services: Services, call: DoorCall, input: z.output<I>) => Promise<z.input<O>>;
}

/** A door tool as the registry holds it, whatever its input and output. */
export interface DoorTool {
  name: string;
  title: string;
  description: string;
  scope: ScopeKey | "any";
  cap?: CapKey;
  input: ObjectSchema;
  output: ObjectSchema;
  annotations: DoorAnnotations;
  /** A door tool that isn't read-only writes, and every write takes an idempotency key. */
  writes: boolean;
  /** The input an agent sends: a write's carries `idempotencyKey`. */
  accepts: ObjectSchema;
  run: (services: Services, call: DoorCall, input: unknown) => Promise<unknown>;
}

/**
 * Binds a door tool to its schemas. A write's input gains
 * `idempotencyKey` here, once, so no write is without one.
 */
export const defineDoorTool = <I extends ObjectSchema, O extends ObjectSchema>(
  spec: DoorToolSpec<I, O>,
): DoorTool => {
  const writes = !spec.annotations.readOnlyHint;
  return {
    ...spec,
    writes,
    accepts: writes
      ? spec.input.extend({
          idempotencyKey: IdempotencyKey.describe(
            "Any text up to 100 characters, new for each write: a retry with the same key writes nothing again and gets the first answer.",
          ),
        })
      : spec.input,
    run: (services, call, input) => spec.run(services, call, input as z.output<I>),
  };
};

/** Whether an agent's scopes open a door tool. */
export const opens = (scopes: readonly ScopeKey[], tool: Pick<DoorTool, "scope">): boolean =>
  tool.scope === "any" || scopes.includes(tool.scope);

/** The read hints every read-only door tool shares. */
export const reads: DoorAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
};

/** A write's hints: with its idempotency key, a retry repeats nothing. */
export const writes: DoorAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
};

/** A project's slug, as `projects.list` gives it. */
export const ProjectSlug = z.string().min(1).describe("A project's slug, from projects.list.");
