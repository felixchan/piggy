import type { CreatorStage } from "@piggy/creators";
import { z } from "zod";

/**
 * Outreach: how an agent's message reaches a creator through Piggy's
 * mailbox, and how their answer comes back. What may happen is data, here;
 * `@piggy/outreach` holds the rules the outbox runs, the database and the
 * door enforce them.
 */

/** A thread's life: written to, answered, or closed (by a suppression, or a no). */
export const threadStatuses = ["open", "replied", "closed"] as const;
export type ThreadStatus = (typeof threadStatuses)[number];

/** Which way a message went: Piggy's, or the creator's. */
export const messageDirections = ["out", "in"] as const;
export type MessageDirection = (typeof messageDirections)[number];

/** Who wrote a message: an agent, the owner, or the creator. */
export const messageAuthors = ["agent", "owner", "creator"] as const;
export type MessageAuthor = (typeof messageAuthors)[number];

/**
 * **What an outgoing message is, each a row:** a pitch opens a thread, a
 * follow-up follows Piggy's own last message, a reply answers theirs.
 */
export const messageKinds = {
  pitch: { title: "Pitch" },
  follow_up: { title: "Follow-up" },
  reply: { title: "Reply" },
} as const satisfies Record<string, { title: string }>;
export type MessageKind = keyof typeof messageKinds;
export const messageKindKeys = Object.keys(messageKinds) as [MessageKind, ...MessageKind[]];
export const MessageKind = z.enum(messageKindKeys);

/** An outgoing message is queued, then sent or failed; an incoming one is received. */
export const messageStatuses = ["queued", "sent", "failed", "received"] as const;
export type MessageStatus = (typeof messageStatuses)[number];

/**
 * **Why an address is suppressed, each a row:** its title, and the stage
 * its creator moves to (a bounce leaves the stage as it is). A suppression
 * is never undone, and a complaint also pauses the mailbox.
 */
export const suppressionReasons = {
  unsubscribed: { title: "Unsubscribed", stage: "opted_out", pauses: false },
  stopped: { title: "Said stop", stage: "opted_out", pauses: false },
  not_interested: { title: "Not interested", stage: "declined", pauses: false },
  bounced: { title: "Bounced", stage: null, pauses: false },
  complained: { title: "Complained", stage: "opted_out", pauses: true },
} as const satisfies Record<string, { title: string; stage: CreatorStage | null; pauses: boolean }>;
export type SuppressionReason = keyof typeof suppressionReasons;
export const suppressionReasonKeys = Object.keys(suppressionReasons) as [
  SuppressionReason,
  ...SuppressionReason[],
];

/**
 * **How an agent sorts a reply, each a row:** the suppression it makes, if
 * any. `interested` moves a creator to Agreed only when the agent says they
 * agreed (`outreach.classify`'s `agreed`).
 */
export const replyClasses = {
  interested: { title: "Interested", suppresses: null },
  question: { title: "A question", suppresses: null },
  later: { title: "Later", suppresses: null },
  not_interested: { title: "Not interested", suppresses: "not_interested" },
} as const satisfies Record<string, { title: string; suppresses: SuppressionReason | null }>;
export type ReplyClass = keyof typeof replyClasses;
export const replyClassKeys = Object.keys(replyClasses) as [ReplyClass, ...ReplyClass[]];
export const ReplyClass = z.enum(replyClassKeys);

/** `outreach.send`: what an agent writes; Piggy adds the first line, the footer and the headers. */
export const OutreachDraft = z.object({
  creatorId: z.uuid(),
  kind: MessageKind,
  subject: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .optional()
    .describe(
      "The subject, for a pitch. A follow-up or a reply carries its thread's, as Gmail threads by it.",
    ),
  body: z
    .string()
    .trim()
    .min(1)
    .max(5000)
    .describe(
      "Plain text, written for this creator. Piggy adds the first line saying it's AI, the footer and the unsubscribe: never write them.",
    ),
});
export type OutreachDraft = z.infer<typeof OutreachDraft>;

/**
 * **A pitch waiting on the owner**: while the
 * program's `pitchReviews` is above zero, `outreach.send`'s pitch becomes
 * a `pitch` proposal; approving it queues it as the rules would.
 */
export const PitchPayload = z.object({
  creatorId: z.uuid(),
  /** For the summary and the view; the creator is read by id. */
  creatorName: z.string().min(1),
  subject: z.string().trim().min(1).max(150),
  body: z.string().trim().min(1).max(5000),
});
export type PitchPayload = z.infer<typeof PitchPayload>;

/** What a link to an unsubscribe looks like in a message: any origin, `/u/` and a signed reference. */
export const unsubscribeLink = /\bhttps?:\/\/[^\s/]+\/u\/[\w-]{20,}/g;

/** A message as an agent reads it: every unsubscribe link in it hidden, so no agent can use one. */
export const withoutUnsubscribeLinks = (body: string): string =>
  body.replace(unsubscribeLink, "[unsubscribe link]");

/** An address as a suppression keeps it: lower-cased and trimmed, before it is hashed. */
export const addressKey = (address: string): string => address.trim().toLowerCase();
