import { canonicalJson, dayOf } from "@piggy/core";
import { type Agent, actions, agents, type Database, projects, type Transaction } from "@piggy/db";
import { describeError, redact } from "@piggy/secrets";
import type { z } from "zod";
import type { Services } from "../services.ts";
import { asJson, logAction } from "../work/log.ts";
import { capsOf, capUse } from "./caps.ts";
import { getDoorTool } from "./registry.ts";
import { type DoorCall, type DoorTool, opens, Refused } from "./tool.ts";

/** What a call through the door came to: the door tool's output, or one line of why not. */
export type CallResult =
  | { ok: true; output: Record<string, unknown> }
  | { ok: false; reason: string };

/** What the agent is told when a call fails inside Piggy; the log keeps the error. */
const FAILED = "It failed inside Piggy. The owner can see why in the action log.";

/** zod's messages, one line, each by its field. */
const invalidLine = (error: z.ZodError) =>
  `invalid input: ${error.issues
    .map((issue) => `${issue.path.map(String).join(".") || "(input)"}: ${issue.message}`)
    .join("; ")}`;

/**
 * Whether a write's input is the one first logged under its idempotency key:
 * compared as the log holds it, redacted JSON, in canonical order.
 */
export const sameInput = (logged: unknown, input: unknown): boolean =>
  canonicalJson(logged) === canonicalJson(asJson(redact(input)));

/**
 * The call's context: the agent, and the ways a door tool reaches a project,
 * which enforce the agent's own list. It notes the project and what was made,
 * for the log.
 */
const callOf = (db: Database, agent: Agent) => {
  const noted = { projectId: null as string | null, ref: null as string | null };
  let within: Promise<string[] | undefined> | undefined;
  const reach = () => {
    within ??= agents.reach(db, agent);
    return within;
  };
  const call: DoorCall = {
    agent,
    reach,
    project: async (slug) => {
      const [project, ids] = await Promise.all([projects.bySlug(db, slug), reach()]);
      if (!project || (ids !== undefined && !ids.includes(project.id))) {
        throw new Refused(`no project "${slug}" this agent may see`);
      }
      noted.projectId = project.id;
      return project;
    },
    made: (ref) => {
      noted.ref = ref;
    },
    caps: () => capsOf(db, agent),
  };
  return { call, noted };
};

/** Runs the door tool, its output parsed through its own schema, then as JSON carries it. */
const execute = async (
  services: Services,
  tool: DoorTool,
  call: DoorCall,
  input: unknown,
): Promise<Record<string, unknown>> =>
  asJson(tool.output.parse(await tool.run(services, call, input))) as Record<string, unknown>;

/**
 * One call of a door tool by an agent: the one path every call takes, and
 * what makes limits data. In order:
 * - the agent's scopes must open the door tool;
 * - the input must pass its schema (a write's carries an idempotency key);
 * - a read runs, and is counted in the log by day;
 * - a write takes the agent's lock for the rest of its transaction, so its
 *   checks and its row are one step: a key already used answers the first
 *   call's result (or refuses another input under it), a cap counts the
 *   agent's successful calls since midnight UTC, and then the write runs
 *   and is logged with its key and result.
 * A refusal says why in one line, and is logged; a failure inside Piggy is
 * logged with its error, and the agent is told only that it failed.
 */
export const callDoorTool = async (
  services: Services,
  agent: Agent,
  name: string,
  args: unknown,
): Promise<CallResult> => {
  const { db } = services;
  const { call, noted } = callOf(db, agent);
  const row = (input: unknown) => ({
    actor: "agent" as const,
    agentId: agent.id,
    tool: name,
    projectId: noted.projectId,
    input,
    ref: noted.ref,
  });
  const refuse = async (reason: string, input: unknown, into: Database | Transaction = db) => {
    await logAction(into, { ...row(input), outcome: "refused", reason });
    return { ok: false as const, reason };
  };
  const failed = async (error: unknown, input: unknown, into: Database | Transaction = db) => {
    const reason = describeError(error);
    services.log("a door tool failed", { agent: agent.name, tool: name, error: reason });
    await logAction(into, { ...row(input), outcome: "failed", reason });
    return { ok: false as const, reason: FAILED };
  };

  const tool = getDoorTool(name);
  if (!tool) return refuse(`no door tool "${name}"`, args);
  if (!opens(agent.scopes, tool)) {
    return refuse(`this key lacks the scope "${tool.scope}"`, args);
  }
  const parsed = tool.accepts.safeParse(args ?? {});
  if (!parsed.success) return refuse(invalidLine(parsed.error), args);
  const { idempotencyKey, ...input } = parsed.data as { idempotencyKey?: string };

  if (!tool.writes) {
    try {
      const output = await execute(services, tool, call, input);
      await actions.countRead(db, { agentId: agent.id, tool: name, day: dayOf(new Date()) });
      return { ok: true, output };
    } catch (error) {
      return error instanceof Refused ? refuse(error.message, input) : failed(error, input);
    }
  }

  const key = idempotencyKey as string;
  return db.transaction(async (tx) => {
    await agents.holdWriteLock(tx, agent.id);
    const prior = await actions.byIdempotencyKey(tx, agent.id, key);
    if (prior) {
      return sameInput(prior.input, input)
        ? { ok: true as const, output: prior.result as Record<string, unknown> }
        : refuse("idempotency key reused with another input", input, tx);
    }
    if (tool.cap) {
      const cap = await capUse(tx, agent, tool.cap);
      if (cap.used >= cap.limit) {
        return refuse(
          `cap ${cap.key} reached: ${cap.limit} a day; it resets at ${cap.resetsAt}`,
          input,
          tx,
        );
      }
    }
    try {
      const output = await execute(services, tool, call, input);
      await logAction(tx, {
        ...row(input),
        outcome: "ok",
        idempotencyKey: key,
        result: output,
      });
      return { ok: true as const, output };
    } catch (error) {
      return error instanceof Refused ? refuse(error.message, input, tx) : failed(error, input, tx);
    }
  });
};
