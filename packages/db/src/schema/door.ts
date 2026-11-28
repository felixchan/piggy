import {
  type ActionActor,
  type ActionOutcome,
  actionActors,
  actionOutcomes,
  type Caps,
  proposalStatuses,
  type ScopeKey,
  type TaskKind,
  taskStatuses,
} from "@piggy/door";
import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { at, createdAt } from "./columns.ts";
import { project } from "./project.ts";

export const actionActor = pgEnum("action_actor", actionActors);
export const actionOutcome = pgEnum("action_outcome", actionOutcomes);
export const proposalStatus = pgEnum("proposal_status", proposalStatuses);
export const taskStatus = pgEnum("task_status", taskStatuses);

/**
 * An agent that works Piggy through the door. Its key is kept only as a
 * hash; what it may do is its scopes, its caps and its projects, read by
 * Piggy on every call. An agent is revoked, never deleted.
 */
export const agent = pgTable("agent", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** A slug: `assistant`. */
  name: text("name").notNull().unique(),
  title: text("title").notNull(),
  /** Keys of core's `scopes`. */
  scopes: text("scopes").array().$type<ScopeKey[]>().notNull(),
  /** A cap key to its limit per day; a cap not named has the registry's default. */
  caps: jsonb("caps").$type<Caps>().notNull().default({}),
  /** The project slugs it may see and act on; empty means every project. */
  projects: text("projects").array().$type<string[]>().notNull().default(sql`'{}'::text[]`),
  /** sha256 of the key, hex. The key itself is never stored. */
  keyHash: text("key_hash").notNull().unique(),
  /** The key's first eight characters, for the console to tell keys apart. */
  keyPrefix: text("key_prefix").notNull(),
  createdAt: createdAt(),
  revokedAt: at("revoked_at"),
  lastSeenAt: at("last_seen_at"),
});

/**
 * The action log: every write through the door, and every owner decision
 * about agents, proposals and tasks. A read is counted, one row per agent,
 * door tool and day (`day`, `count`), never logged call by call.
 */
export const action = pgTable(
  "action",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actor: actionActor("actor").$type<ActionActor>().notNull(),
    /** Null for the owner. */
    agentId: uuid("agent_id").references(() => agent.id),
    /** The door tool's or the route's name. */
    tool: text("tool").notNull(),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "set null" }),
    /** Through `@piggy/secrets`' redaction; null on a read's count. */
    input: jsonb("input"),
    outcome: actionOutcome("outcome").$type<ActionOutcome>().notNull(),
    /** Why it was refused or failed, in one plain line. */
    reason: text("reason"),
    /** What it made or touched: a proposal's id, a run's id. */
    ref: text("ref"),
    /** The agent's key for a write that succeeded: a second call with it is answered from here. */
    idempotencyKey: text("idempotency_key"),
    /** What the call answered, so a retry under its idempotency key gets the same. */
    result: jsonb("result"),
    /** A read's day (UTC), on its count row only. */
    day: date("day", { mode: "string" }),
    /** The calls a row stands for: one, or a day's reads. */
    count: integer("count").notNull().default(1),
    at: at("at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("action_idempotency_key")
      .on(t.agentId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    uniqueIndex("action_reads_key").on(t.agentId, t.tool, t.day).where(sql`${t.day} is not null`),
    index("action_agent_at_idx").on(t.agentId, t.at),
    check("action_actor_agent", sql`(${t.actor} = 'agent') = (${t.agentId} is not null)`),
  ],
);

/**
 * Something with a consequence an agent asks the owner to approve: a payload of
 * a registered kind, checked by its schema. Approving runs the kind's
 * `apply` once, in the transaction that marks it approved.
 */
export const proposal = pgTable(
  "proposal",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "cascade" }),
    /** A key of the api's proposal kinds. */
    kind: text("kind").notNull(),
    payload: jsonb("payload").notNull(),
    /** The kind's one line, from the payload. */
    summary: text("summary").notNull(),
    /** The agent that proposed it; null for Piggy itself, as the worker's monthly batch. */
    proposedBy: uuid("proposed_by").references(() => agent.id),
    status: proposalStatus("status").notNull().default("waiting"),
    /** The owner's, on a decision. */
    note: text("note").notNull().default(""),
    decidedAt: at("decided_at"),
    appliedAt: at("applied_at"),
    /** What applying made, such as a change's id. */
    ref: text("ref"),
    /** Why applying failed. */
    error: text("error"),
    /** What the owner changed in the payload on approving it, by field; null if nothing. */
    changes: jsonb("changes").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
    expiresAt: at("expires_at").notNull(),
  },
  (t) => [
    index("proposal_status_created_idx").on(t.status, t.createdAt),
    index("proposal_proposed_by_idx").on(t.proposedBy, t.createdAt),
  ],
);

/**
 * Work the owner leaves for the agents. One agent claims it at a time; a claim
 * not finished in a day lapses, and it opens again.
 */
export const task = pgTable(
  "task",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").references(() => project.id, { onDelete: "cascade" }),
    /** A key of core's `taskKinds`. */
    kind: text("kind").$type<TaskKind>().notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    /** One agent, or null for any agent. */
    assignee: uuid("assignee").references(() => agent.id),
    status: taskStatus("status").notNull().default("open"),
    claimedBy: uuid("claimed_by").references(() => agent.id),
    claimedAt: at("claimed_at"),
    result: text("result"),
    /** Why the last agent to hold it gave it back. */
    releasedReason: text("released_reason"),
    doneAt: at("done_at"),
    dueAt: at("due_at"),
    /** `owner`, or the name of the rule that made it (core's `taskRules`). */
    createdBy: text("created_by").notNull().default("owner"),
    /** A rule's task is made once: `<rule>:<subject>:<due time>`. Null by hand. */
    ruleKey: text("rule_key"),
    createdAt: createdAt(),
  },
  (t) => [
    index("task_status_created_idx").on(t.status, t.createdAt),
    uniqueIndex("task_rule_key").on(t.ruleKey).where(sql`${t.ruleKey} is not null`),
  ],
);
