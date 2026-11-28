import type { RunStatus as Status } from "@piggy/core";
import { Badge } from "@piggy/ui/components/badge";
import type { ComponentProps } from "react";

const looks: Record<Status, { label: string; variant: ComponentProps<typeof Badge>["variant"] }> = {
  queued: { label: "Queued", variant: "outline" },
  running: { label: "Running", variant: "default" },
  succeeded: { label: "Succeeded", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
};

export function RunStatus({ status }: { status: Status }) {
  const look = looks[status];
  return <Badge variant={look.variant}>{look.label}</Badge>;
}
