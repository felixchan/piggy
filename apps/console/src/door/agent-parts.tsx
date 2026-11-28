import { scopes } from "@piggy/door";
import { Badge } from "@piggy/ui/components/badge";
import type { AgentInfo } from "../lib/api.ts";
import { ago, number } from "../lib/format.ts";

/** An agent's scopes, as badges. */
export function ScopeBadges({ agent }: { agent: Pick<AgentInfo, "scopes"> }) {
  return (
    <span className="flex flex-wrap gap-1">
      {agent.scopes.map((key) => (
        <Badge key={key} variant="secondary">
          {scopes[key].title}
        </Badge>
      ))}
    </span>
  );
}

/** Each cap's use today against its limit: "Runs started 3 / 50". */
export function CapsToday({ agent }: { agent: Pick<AgentInfo, "today"> }) {
  return (
    <span className="flex flex-col gap-0.5 tabular-nums">
      {agent.today.map((cap) => (
        <span key={cap.key} className="whitespace-nowrap">
          {cap.title} {number(cap.used)} / {number(cap.limit)}
        </span>
      ))}
    </span>
  );
}

/** When an agent last called, or never. */
export const lastSeen = (agent: Pick<AgentInfo, "lastSeenAt">): string =>
  agent.lastSeenAt ? ago(agent.lastSeenAt) : "Never";

/** An agent's key, by its first characters only. */
export const keyShown = (agent: Pick<AgentInfo, "keyPrefix">): string => `${agent.keyPrefix}…`;
