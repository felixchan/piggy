import type { ActionOutcome, ProposalStatus, TaskStatus } from "@piggy/door";
import type { ActionInfo } from "./api.ts";
import { counted } from "./format.ts";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

interface Badged {
  label: string;
  variant: BadgeVariant;
}

/** A proposal's status, as its badge says it. */
export const proposalBadges: Record<ProposalStatus, Badged> = {
  waiting: { label: "Waiting", variant: "default" },
  approved: { label: "Approved", variant: "secondary" },
  declined: { label: "Declined", variant: "outline" },
  expired: { label: "Expired", variant: "outline" },
  failed: { label: "Failed", variant: "destructive" },
};

/** A task's status, as its badge says it. */
export const taskBadges: Record<TaskStatus, Badged> = {
  open: { label: "Open", variant: "default" },
  claimed: { label: "Claimed", variant: "secondary" },
  done: { label: "Done", variant: "outline" },
  dropped: { label: "Dropped", variant: "outline" },
};

/** What a row of the action log came to. */
export const outcomeBadges: Record<ActionOutcome, Badged> = {
  ok: { label: "Done", variant: "secondary" },
  refused: { label: "Refused", variant: "outline" },
  failed: { label: "Failed", variant: "destructive" },
};

/**
 * A row of an agent's log in one line: a day's reads by their count, a
 * refusal or failure by its reason, anything else by what it touched.
 */
export const actionLine = (action: Pick<ActionInfo, "day" | "count" | "reason" | "ref">): string =>
  action.day !== null
    ? `${counted(action.count, "read", "reads")} on ${action.day}`
    : (action.reason ?? (action.ref ? `made ${action.ref.slice(0, 8)}` : ""));

/** The MCP address and the key, as an agent's settings take them. */
export const connectionLines = (address: string, key: string): string =>
  `MCP server: ${address}\nAuthorization: Bearer ${key}`;

/** Caps as the form sends them: only those set, each a whole number. */
export const capsOf = (typed: Record<string, string>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(typed)
      .filter(([, value]) => value.trim() !== "")
      .map(([key, value]) => [key, Number(value)]),
  );
