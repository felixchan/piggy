import { type Agent, actions, type Database, type Transaction } from "@piggy/db";
import { type CapKey, capDayStart, capKeys, capLimit, capResetsAt, caps } from "@piggy/door";
import { doorToolsUnder } from "./registry.ts";
import type { CapUse } from "./tool.ts";

/**
 * One cap's use today: the agent's limit, and its successful calls of the
 * door tools under the cap since midnight UTC, counted in the action log.
 */
export const capUse = async (
  db: Database | Transaction,
  agent: Pick<Agent, "id" | "caps">,
  key: CapKey,
  now = new Date(),
): Promise<CapUse> => ({
  key,
  title: caps[key].title,
  limit: capLimit(agent.caps, key),
  used: await actions.countSince(
    db,
    agent.id,
    doorToolsUnder(key).map((tool) => tool.name),
    capDayStart(now),
  ),
  resetsAt: capResetsAt(now).toISOString(),
});

/** Every cap's use today: `door.whoami` and the Agents page alike. */
export const capsOf = (db: Database, agent: Pick<Agent, "id" | "caps">, now = new Date()) =>
  Promise.all(capKeys.map((key) => capUse(db, agent, key, now)));
