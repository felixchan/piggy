import type { SuppressionReason } from "./outreach.ts";

/**
 * **A message that came back, as the reply rules read it:** who it is
 * from, its subject, the text of its plain parts, and, for a report, its
 * kind (RFC 6522's `report-type`: `delivery-status` for a bounce,
 * `feedback-report` for an abuse report).
 */
export interface Incoming {
  from: string;
  subject: string;
  text: string;
  reportType: string | null;
}

/**
 * **The phrases that say stop,** matched whole-word and in any case in a
 * reply's first lines: what people write when they want no more.
 */
export const stopPhrases = [
  "stop",
  "unsubscribe",
  "remove me",
  "take me off",
  "opt out",
  "opt-out",
  "no more emails",
  "do not email",
  "don't email",
  "do not contact",
  "don't contact",
  "leave me alone",
] as const;

/** How many of a reply's own lines are read for a stop. */
export const STOP_LINES = 3;

/** The line a mail program writes above the message it quotes. */
const quoteHeader = /^on .+wrote:$/i;

/**
 * A reply's first lines of its own: non-empty, before what it quotes (a
 * `>` line, or the "On … wrote:" above it) and before a signature.
 */
export const ownLines = (text: string, count = STOP_LINES): string[] => {
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith(">") || quoteHeader.test(line) || line === "--") break;
    if (line.length > 0) lines.push(line);
    if (lines.length === count) break;
  }
  return lines;
};

const phrasePattern = (phrase: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${phrase.replace(/ /g, "\\s+")}(?![\\p{L}\\p{N}])`, "iu");

const phrasePatterns = stopPhrases.map(phrasePattern);

/** Whether a reply's first lines say stop. */
export const saysStop = (text: string): boolean => {
  const lines = ownLines(text).join("\n");
  return phrasePatterns.some((pattern) => pattern.test(lines));
};

/** The senders a delivery failure comes from. */
const mailerDaemon = /(^|[<\s])(mailer-daemon|postmaster)@/i;

export interface ReplyRule {
  reason: SuppressionReason;
  matches: (mail: Incoming) => boolean;
}

/**
 * **The reply rules, in order; the first that matches wins.** Each suppresses the address by rule, never by an agent's judgment.
 * - `unsubscribed`: the List-Unsubscribe mailto, a mail whose subject is
 *   "unsubscribe" (the one-click link suppresses at `/u` itself);
 * - `stopped`: the reply's first lines say stop;
 * - `bounced`: a delivery failure, from the mailer daemon or as a delivery
 *   status report;
 * - `complained`: an abuse report about one of Piggy's messages.
 */
export const replyRules: readonly ReplyRule[] = [
  { reason: "unsubscribed", matches: (mail) => /^\s*unsubscribe\s*$/i.test(mail.subject) },
  { reason: "stopped", matches: (mail) => saysStop(mail.text) },
  {
    reason: "bounced",
    matches: (mail) => mail.reportType === "delivery-status" || mailerDaemon.test(mail.from),
  },
  { reason: "complained", matches: (mail) => mail.reportType === "feedback-report" },
];

/** The suppression a message that came back makes, or null when it is a reply for the agents. */
export const settleReply = (mail: Incoming): SuppressionReason | null =>
  replyRules.find((rule) => rule.matches(mail))?.reason ?? null;
