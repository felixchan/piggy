import type { AppOutput } from "@piggy/tool-appstore-app";
import { number } from "../../lib/format.ts";
import type { RunSummaryProps } from "../view.tsx";

export function RunSummary({ output }: RunSummaryProps<AppOutput>) {
  if (!output) return <span className="text-muted-foreground">–</span>;
  if (!output.app) return <span className="text-muted-foreground">Not in this storefront</span>;
  return (
    <span>
      {output.app.name} · {number(output.app.ratingCount)} ratings · v{output.app.version}
    </span>
  );
}
