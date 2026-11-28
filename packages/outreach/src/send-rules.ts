import { type ConnectionStatus, dayOf } from "@piggy/core";
import { type CreatorStage, creatorStages } from "@piggy/creators";
import type { MessageKind, ThreadStatus } from "./outreach.ts";

/**
 * What can change while a message waits in the queue: the creator's stage,
 * the address's suppression, the mailbox's health. The rules that read only
 * these run again at send time.
 */
export interface Standing {
  stage: CreatorStage;
  suppressed: boolean;
  /** The project's gmail connection, or null when there is none. */
  mailbox: { status: ConnectionStatus; paused: boolean } | null;
}

/** A thread with the creator, as the rules read it. */
export interface ThreadFacts {
  status: ThreadStatus;
  /** Whether the creator has written on it. */
  replied: boolean;
  /** Piggy's follow-ups on it since the creator last wrote, failed ones not counted. */
  followUps: number;
  /** When Piggy's last message on it went, or was queued to go. */
  lastOutAt: Date | null;
}

/** **Everything the send rules read,** gathered before they run, so each rule is pure. */
export interface SendFacts extends Standing {
  kind: MessageKind;
  creator: {
    name: string;
    email: string | null;
    emailSourceUrl: string | null;
    emailFoundAt: Date | null;
    country: string;
  };
  /** The program's territories. */
  territories: readonly string[];
  /** The creator's latest thread, or null before a pitch. */
  thread: ThreadFacts | null;
  now: Date;
  followUpDays: readonly number[];
  maxFollowUps: number;
  /** Where the unsubscribe link points, or null when Piggy has nowhere public. */
  unsubscribeBase: string | null;
  /** The day the message would go, as the mailbox's cap counts it. */
  day: { at: Date; sends: number; cap: number; rampDay: number };
  /** The agent's own `outreach.send` cap today. */
  agent: { used: number; limit: number };
}

/** What a standing rule does to a waiting message it refuses at send time. */
export type AtSend = "fail" | "wait";

interface Rule<F> {
  key: string;
  /** Whether the message may go. */
  passes: (facts: F) => boolean;
  /** The one line it refuses with. */
  refusal: (facts: F) => string;
}

/** A rule of what can't change while a message waits: run when it is written. */
type WrittenRule = Rule<SendFacts> & { atSend?: never };
/** A rule of what can: run again when it goes, failing the message or keeping it waiting. */
type StandingRule = Rule<Standing> & { atSend: AtSend };
export type SendRule = WrittenRule | StandingRule;

const DAY_MS = 86_400_000;

/** The wait before a thread's next follow-up: its row of `followUpDays`, or the last. */
export const followUpWait = (followUpDays: readonly number[], followUps: number): number =>
  followUpDays[Math.min(followUps, followUpDays.length - 1)] ?? 0;

const followUpDue = (facts: SendFacts): Date | null =>
  facts.thread?.lastOutAt
    ? new Date(
        facts.thread.lastOutAt.getTime() +
          followUpWait(facts.followUpDays, facts.thread.followUps) * DAY_MS,
      )
    : null;

const threadRefusals: Record<MessageKind, (facts: SendFacts) => string | null> = {
  pitch: ({ thread }) =>
    thread === null ? null : "a pitch goes once: this creator has a thread; follow up on it",
  follow_up: ({ thread }) => (thread === null ? "no thread with this creator: pitch first" : null),
  reply: ({ thread }) =>
    thread === null
      ? "no thread with this creator: pitch first"
      : thread.replied
        ? null
        : "a reply answers theirs, and they haven't written on this thread",
};

const followUpRefusal = (facts: SendFacts): string | null => {
  const { thread } = facts;
  if (facts.kind !== "follow_up" || thread === null) return null;
  if (thread.replied) return "they replied: answer with a reply, not a follow-up";
  if (thread.followUps >= facts.maxFollowUps) {
    return `the thread has had its ${facts.maxFollowUps} follow-ups without a reply: stop`;
  }
  const due = followUpDue(facts);
  return due !== null && facts.now < due
    ? `a follow-up waits ${followUpWait(facts.followUpDays, thread.followUps)} days after Piggy's last message: it may go from ${due.toISOString()}`
    : null;
};

const mailboxRefusal = ({ mailbox }: Standing): string | null =>
  mailbox === null
    ? "no mailbox: connect Gmail on the project's page"
    : mailbox.status !== "ok"
      ? "the mailbox's connection isn't checked ok: check it on the project's page"
      : mailbox.paused
        ? "the mailbox is paused after a complaint, until the owner unpauses it on Outreach"
        : null;

const capRefusal = ({ day, agent }: SendFacts): string | null =>
  day.sends >= day.cap
    ? `the mailbox's cap for ${dayOf(day.at)} is reached: ${day.cap} a day, on day ${day.rampDay} of its ramp`
    : agent.used >= agent.limit
      ? `this agent's outreach.send cap is reached: ${agent.limit} a day`
      : null;

const upper = (codes: readonly string[]) => codes.map((code) => code.toUpperCase()).join(", ");

/**
 * **The send rules, in order.** The outbox runs every one before a message is queued and refuses
 * with the first that fails; the standing ones run again when it goes.
 * `thread` is the outbox's own: a pitch opens the one thread, and a
 * follow-up or reply goes on it.
 */
export const sendRules: readonly SendRule[] = [
  {
    key: "published_address",
    passes: ({ creator }) =>
      creator.email !== null && creator.emailSourceUrl !== null && creator.emailFoundAt !== null,
    refusal: ({ creator }) =>
      `${creator.name} has no published address: give their business email and the page it was published on (creators.update)`,
  },
  {
    key: "country",
    passes: ({ creator, territories }) => territories.includes(creator.country),
    refusal: ({ creator, territories }) =>
      `${creator.name} is in ${creator.country.toUpperCase()}, outside the program's territories (${upper(territories)})`,
  },
  {
    key: "not_suppressed",
    atSend: "fail",
    passes: ({ suppressed }) => !suppressed,
    refusal: () => "the address is on the suppression list: it never hears from Piggy again",
  },
  {
    key: "stage",
    atSend: "fail",
    passes: ({ stage }) => creatorStages[stage].open,
    refusal: ({ stage }) => `the creator is ${creatorStages[stage].title}: no one writes to them`,
  },
  {
    key: "thread",
    passes: (facts) => threadRefusals[facts.kind](facts) === null,
    refusal: (facts) => threadRefusals[facts.kind](facts) ?? "",
  },
  {
    key: "follow_ups",
    passes: (facts) => followUpRefusal(facts) === null,
    refusal: (facts) => followUpRefusal(facts) ?? "",
  },
  {
    key: "unsubscribe",
    passes: ({ unsubscribeBase }) => unsubscribeBase !== null,
    refusal: () => "Piggy has no public address for the unsubscribe link: set PIGGY_PUBLIC_URL",
  },
  {
    key: "cap",
    passes: (facts) => capRefusal(facts) === null,
    refusal: (facts) => capRefusal(facts) ?? "",
  },
  {
    key: "mailbox",
    atSend: "wait",
    passes: (standing) => mailboxRefusal(standing) === null,
    refusal: (standing) => mailboxRefusal(standing) ?? "",
  },
];

export interface SendRefusal {
  rule: string;
  sentence: string;
}

/** The first send rule a message fails, with its sentence; null when it may be queued. */
export const sendRefusal = (facts: SendFacts): SendRefusal | null => {
  const rule = sendRules.find((row) => !row.passes(facts));
  return rule ? { rule: rule.key, sentence: rule.refusal(facts) } : null;
};

/**
 * The first standing rule a waiting message fails when it is due, and what
 * that does to it: fail it, or keep it waiting.
 */
export const standingRefusal = (standing: Standing): (SendRefusal & { atSend: AtSend }) | null => {
  for (const rule of sendRules) {
    if (rule.atSend !== undefined && !rule.passes(standing)) {
      return { rule: rule.key, sentence: rule.refusal(standing), atSend: rule.atSend };
    }
  }
  return null;
};
