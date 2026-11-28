import { type Agent, agents } from "@piggy/db";
import type { AgentChanges, NewAgent } from "@piggy/door";
import { makeKey } from "../door/keys.ts";
import type { Services } from "../services.ts";
import { ownerDid } from "./log.ts";

/** An agent as the console and the agent itself see it: never its key's hash. */
export const agentView = ({ keyHash: _, ...agent }: Agent) => agent;
export type AgentView = ReturnType<typeof agentView>;

/** A made or re-keyed agent, with its key: the one answer that carries it, once. */
export interface Keyed {
  agent: AgentView;
  key: string;
}

/** Makes an agent and its key; `undefined` if the name is taken. */
export const makeAgent = async (
  { db }: Pick<Services, "db">,
  values: NewAgent,
): Promise<Keyed | undefined> => {
  if (await agents.byName(db, values.name)) return undefined;
  const { key, record } = makeKey();
  const agent = await agents.create(db, { ...values, ...record });
  await ownerDid(db, {
    tool: "agents.make",
    projectId: null,
    input: values,
    outcome: "ok",
    ref: agent.id,
  });
  return { agent: agentView(agent), key };
};

/** A live agent's title, scopes, caps or projects changed: read on its next call. */
export const updateAgent = async (
  { db }: Pick<Services, "db">,
  name: string,
  changes: AgentChanges,
): Promise<AgentView | undefined> => {
  const found = await agents.byName(db, name);
  const agent = found && (await agents.update(db, found.id, changes));
  if (!agent) return undefined;
  await ownerDid(db, {
    tool: "agents.update",
    projectId: null,
    input: { name, ...changes },
    outcome: "ok",
    ref: agent.id,
  });
  return agentView(agent);
};

/** A new key for a live agent; the old one is refused from now on. */
export const replaceKey = async (
  { db }: Pick<Services, "db">,
  name: string,
): Promise<Keyed | undefined> => {
  const found = await agents.byName(db, name);
  if (!found) return undefined;
  const { key, record } = makeKey();
  const agent = await agents.replaceKey(db, found.id, record);
  if (!agent) return undefined;
  await ownerDid(db, {
    tool: "agents.replace-key",
    projectId: null,
    input: { name },
    outcome: "ok",
    ref: agent.id,
  });
  return { agent: agentView(agent), key };
};

/** Revokes an agent: its key stops working at once; it stays in the log. */
export const revokeAgent = async (
  { db }: Pick<Services, "db">,
  name: string,
): Promise<AgentView | undefined> => {
  const found = await agents.byName(db, name);
  const agent = found && (await agents.revoke(db, found.id));
  if (!agent) return undefined;
  await ownerDid(db, {
    tool: "agents.revoke",
    projectId: null,
    input: { name },
    outcome: "ok",
    ref: agent.id,
  });
  return agentView(agent);
};
