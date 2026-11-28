import { addMonths as addMonthsOf, Slug } from "@piggy/core";
import { z } from "zod";

/**
 * The door: how agents work Piggy without touching its code or its
 * database. What an agent may do is data, here, enforced by Piggy and
 * never asked of the agent.
 */

/** What an agent's key may open: each scope a row, its title and what it allows. */
export const scopes = {
  read: {
    title: "Read",
    allows: "Projects, a project's numbers and changes, Piggy's tools and their runs.",
  },
  research: { title: "Research", allows: "Start runs of Piggy's tools." },
  propose: {
    title: "Propose",
    allows: "Make proposals for the owner to approve, and read its own.",
  },
  tasks: {
    title: "Tasks",
    allows: "Take the tasks the owner leaves, finish them, or give them back.",
  },
  creators: {
    title: "Creators",
    allows: "Add and research creators, record their posts and the checks of them.",
  },
  outreach: {
    title: "Outreach",
    allows: "Write to creators through Piggy's mailbox, and read and sort their replies.",
  },
} as const satisfies Record<string, { title: string; allows: string }>;
export type ScopeKey = keyof typeof scopes;
export const scopeKeys = Object.keys(scopes) as [ScopeKey, ...ScopeKey[]];
export const Scope = z.enum(scopeKeys);

/**
 * What a door tool may be held to per day: each cap a row, with the limit
 * an agent has when its own row sets none.
 */
export const caps = {
  "runs.start": { title: "Runs started", perDay: 50 },
  "proposals.make": { title: "Proposals made", perDay: 20 },
  "creators.add": { title: "Creators added", perDay: 50 },
  "posts.add": { title: "Posts recorded", perDay: 50 },
  /** The program's own day cap by default (`outreachDailyCap`); the mailbox's cap holds as well. */
  "outreach.send": { title: "Messages written", perDay: 30 },
} as const satisfies Record<string, { title: string; perDay: number }>;
export type CapKey = keyof typeof caps;
export const capKeys = Object.keys(caps) as [CapKey, ...CapKey[]];
export const CapKey = z.enum(capKeys);

/** An agent's own limits, by cap; a cap it doesn't name has the registry's default. */
export const Caps = z.partialRecord(CapKey, z.number().int().min(0).max(100_000));
export type Caps = z.infer<typeof Caps>;

/** The day's limit of one cap for an agent. */
export const capLimit = (own: Caps, key: CapKey): number => own[key] ?? caps[key].perDay;

/** A cap's day: from midnight UTC. */
export const capDayStart = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

/** When a cap resets: the next midnight UTC. */
export const capResetsAt = (now: Date): Date =>
  new Date(capDayStart(now).getTime() + 24 * 60 * 60 * 1000);

/** `POST /api/agents`: an agent and what its key may do. Its key is made by Piggy. */
export const NewAgent = z.object({
  name: Slug,
  title: z.string().trim().min(1).max(80),
  scopes: z.array(Scope).min(1, "give it at least one scope"),
  caps: Caps.default({}),
  /** The projects it may see and act on, by slug; none means every project. */
  projects: z.array(Slug).default([]),
});
export type NewAgent = z.infer<typeof NewAgent>;

/** `PATCH /api/agents/:name`: what the owner may change of an agent once it is made. */
export const AgentChanges = NewAgent.pick({
  title: true,
  scopes: true,
  caps: true,
  projects: true,
}).partial();
export type AgentChanges = z.infer<typeof AgentChanges>;

/** Who wrote a row of the action log. */
export const actionActors = ["agent", "owner"] as const;
export type ActionActor = (typeof actionActors)[number];

/** What a call through the door, or an owner's decision, came to. */
export const actionOutcomes = ["ok", "refused", "failed"] as const;
export type ActionOutcome = (typeof actionOutcomes)[number];

/** What an agent sends with every write, so a retried call writes once. */
export const IdempotencyKey = z.string().min(1).max(100);

/** A proposal's life: waiting on the owner, then decided, lapsed, or failed in applying. */
export const proposalStatuses = ["waiting", "approved", "declined", "expired", "failed"] as const;
export const ProposalStatus = z.enum(proposalStatuses);
export type ProposalStatus = z.infer<typeof ProposalStatus>;

/** How long a proposal waits before it lapses, by default. */
export const PROPOSAL_DAYS = 14;

/**
 * `POST /api/proposals/:id/approve` and `…/decline`: the owner's optional note,
 * and, approving a kind that allows it, what the owner changed in the payload.
 */
export const Decision = z.object({
  note: z.string().trim().max(500).default(""),
  changes: z.record(z.string(), z.unknown()).nullable().default(null),
});
export type Decision = z.infer<typeof Decision>;

/** A task's life: open to take, claimed by an agent, done, or dropped by the owner. */
export const taskStatuses = ["open", "claimed", "done", "dropped"] as const;
export const TaskStatus = z.enum(taskStatuses);
export type TaskStatus = z.infer<typeof TaskStatus>;

/** A claim not finished in this long lapses, and the task opens again. */
export const TASK_CLAIM_HOURS = 24;

/**
 * The kinds of task: each a row, its title and its payload. `ask` is a task
 * The owner writes by hand; later kinds come with the rules that make them.
 */
export const taskKinds = {
  ask: { title: "Ask", payload: z.object({}) },
  check_post: {
    title: "Check a post",
    payload: z.object({ post: z.uuid() }),
  },
  answer: {
    title: "Answer a reply",
    payload: z.object({ thread: z.uuid(), message: z.uuid() }),
  },
  follow_up: {
    title: "Follow up",
    payload: z.object({ thread: z.uuid() }),
  },
  renew_tax_form: {
    title: "Renew a tax form",
    payload: z.object({ creator: z.uuid() }),
  },
  invite: {
    title: "Send the invitation",
    payload: z.object({ creator: z.uuid(), deal: z.uuid() }),
  },
} as const satisfies Record<string, { title: string; payload: z.ZodType }>;
export type TaskKind = keyof typeof taskKinds;
export const TaskKind = z.enum(Object.keys(taskKinds) as [TaskKind, ...TaskKind[]]);

const DAY_MS = 86_400_000;

/** What makes a rule's task: the hourly schedule, a reply read from the mailbox, or a deal's approval. */
export type TaskRuleTrigger = "schedule" | "reply" | "approval";

/**
 * **The rules that make tasks, each a row:** its title, the task kind it
 * makes, what makes it, and its own timing. The worker runs every scheduled
 * rule hourly, while the project's creator program is on; a rule's task is
 * made once per (rule, subject, due time). `check_post` checks a post's
 * disclosure and claims at 24 hours and 7 days after it, then every 30 days
 * while the deal runs and for three months after it ends, as the FTC
 * expects of an advertiser. `follow_up` asks for a thread's next
 * follow-up once the program's `followUpDays` have passed with no reply,
 * up to its `maxFollowUps`. `answer` is made by the mailbox's reading, for
 * each reply no rule of the outbox settles. `invite` is made by a deal's
 * approval, once per deal: the creator's invitation to the creators' host,
 * for an agent to send in their thread.
 */
export const taskRules = {
  check_post: {
    title: "Check a post",
    kind: "check_post",
    by: "schedule",
    firstChecksDays: [1, 7],
    everyDays: 30,
    afterDealMonths: 3,
  },
  follow_up: { title: "Follow up", kind: "follow_up", by: "schedule" },
  answer: { title: "Answer a reply", kind: "answer", by: "reply" },
  invite: { title: "Send the invitation", kind: "invite", by: "approval" },
  /** A tax form that runs out: a fresh invite is sent this many days before. */
  renew_tax_form: {
    title: "Renew a tax form",
    kind: "renew_tax_form",
    by: "schedule",
    daysBefore: 60,
  },
} as const satisfies Record<
  string,
  { title: string; kind: TaskKind; by: TaskRuleTrigger } & Record<string, unknown>
>;
export type TaskRuleKey = keyof typeof taskRules;
export const taskRuleKeys = Object.keys(taskRules) as [TaskRuleKey, ...TaskRuleKey[]];
/** The rules the hourly schedule runs. */
export type ScheduledRuleKey = {
  [K in TaskRuleKey]: (typeof taskRules)[K]["by"] extends "schedule" ? K : never;
}[TaskRuleKey];

/**
 * **When a post is checked:** its first checks (24 hours and 7 days after
 * the moment it was posted), then every 30 days after the last of them
 * while the deal runs, and for three months after it ends; never past
 * `until`. A deal still running is `null`.
 */
export const postCheckTimes = (
  postedAt: Date,
  dealEndedAt: Date | null,
  until: Date,
  rule: (typeof taskRules)["check_post"] = taskRules.check_post,
): Date[] => {
  const at = (days: number) => new Date(postedAt.getTime() + days * DAY_MS);
  const lastFirst = Math.max(...rule.firstChecksDays);
  const stopsAt =
    dealEndedAt === null ? until : minDate(until, addMonthsOf(dealEndedAt, rule.afterDealMonths));
  const times = rule.firstChecksDays.map(at).filter((time) => time <= until);
  for (let days = lastFirst + rule.everyDays; at(days) <= stopsAt; days += rule.everyDays) {
    times.push(at(days));
  }
  return times;
};

const minDate = (a: Date, b: Date) => (a < b ? a : b);

/** `POST /api/tasks`: an `ask` task, written by hand. */
export const NewTask = z.object({
  /** A project's slug; a task never needs one. */
  project: Slug.nullable().default(null),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().max(4000).default(""),
  /** An agent's name, or null for any agent. */
  assignee: Slug.nullable().default(null),
  /** When it is wanted by, as an ISO time. */
  dueAt: z.iso.datetime({ offset: true }).nullable().default(null),
});
export type NewTask = z.infer<typeof NewTask>;
