import { type OutreachRamp, type SendingWindow, weekdays } from "@piggy/creators";
import {
  type MessageAuthor,
  type MessageKind,
  type MessageStatus,
  messageKinds,
  type SuppressionReason,
  suppressionReasons,
  type ThreadStatus,
} from "@piggy/outreach";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

interface Badged {
  label: string;
  variant: BadgeVariant;
}

/** A thread's status, as its badge says it. */
export const threadBadges: Record<ThreadStatus, Badged> = {
  open: { label: "Waiting", variant: "outline" },
  replied: { label: "Replied", variant: "default" },
  closed: { label: "Closed", variant: "secondary" },
};

/** A message's status, as its badge says it. */
export const messageBadges: Record<MessageStatus, Badged> = {
  queued: { label: "Queued", variant: "outline" },
  sent: { label: "Sent", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
  received: { label: "Received", variant: "default" },
};

/** What a message is, in a word: Piggy's kind, or the creator's reply. */
export const messageLabel = (direction: "out" | "in", kind: MessageKind | null): string =>
  direction === "in" ? "Their reply" : kind === null ? "Message" : messageKinds[kind].title;

/** Who wrote a message, in words. */
export const authorLines: Record<MessageAuthor, string> = {
  agent: "Written by an agent",
  owner: "Written by the owner",
  creator: "From the creator",
};

/** Why an address is suppressed, in words. */
export const suppressionLine = (reason: SuppressionReason): string =>
  suppressionReasons[reason].title;

/** A suppression's hash, short: enough to tell two apart, never the address. */
export const shortHash = (hash: string): string => hash.slice(0, 12);

/** "Mon 2 Nov, 9:00 in America/Chicago": when a queued message goes, in the recipient's time. */
export const goesLine = (iso: string, zone: string): string =>
  `${new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso))} in ${zone}`;

const dayTitles: Record<(typeof weekdays)[number], string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

/** A day's title, for the window's checks. */
export const weekdayTitle = (day: (typeof weekdays)[number]): string => dayTitles[day];

/** The window in words: "9:00–17:00, Mon–Fri". */
export const windowLine = (window: SendingWindow): string => {
  const days = weekdays.filter((day) => window.days.includes(day));
  const indexes = days.map((day) => weekdays.indexOf(day));
  const run =
    days.length > 2 && indexes.every((n, i) => i === 0 || n === (indexes[i - 1] ?? 0) + 1);
  const first = days[0];
  const last = days.at(-1);
  const named =
    run && first && last
      ? `${dayTitles[first]}–${dayTitles[last]}`
      : days.map((d) => dayTitles[d]).join(", ");
  return `${window.from}:00–${window.until}:00, ${named}`;
};

/** The ramp in words: "5 from day 0, 10 from day 7, …". */
export const rampLine = (ramp: OutreachRamp): string =>
  ramp.map((step) => `${step.cap} from day ${step.fromDay}`).join(", ");

/** The ramp's steps as the owner types them: "0:5, 7:10". */
export const rampText = (ramp: OutreachRamp): string =>
  ramp.map((step) => `${step.fromDay}:${step.cap}`).join(", ");

/** What the owner typed as the ramp, as steps; whatever doesn't read is left for the schema to refuse. */
export const rampOf = (text: string): OutreachRamp =>
  text
    .split(",")
    .map((cell) => cell.trim())
    .filter(Boolean)
    .map((cell) => {
      const [fromDay, cap] = cell.split(":").map((part) => Number(part.trim()));
      return { fromDay: fromDay ?? Number.NaN, cap: cap ?? Number.NaN };
    });
