import { Badge } from "@piggy/ui/components/badge";
import type { ComponentProps } from "react";
import type { ConnectionState } from "../lib/connections.ts";

const looks: Record<
  ConnectionState,
  { label: string; variant: ComponentProps<typeof Badge>["variant"] }
> = {
  "not-connected": { label: "Not connected", variant: "outline" },
  unchecked: { label: "Not checked", variant: "secondary" },
  ok: { label: "Connected", variant: "default" },
  failing: { label: "Failing", variant: "destructive" },
};

export function ConnectionStatus({ state }: { state: ConnectionState }) {
  const look = looks[state];
  return <Badge variant={look.variant}>{look.label}</Badge>;
}
