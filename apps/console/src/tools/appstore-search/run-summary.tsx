import { crowding, type SearchOutput } from "@piggy/tool-appstore-search";
import type { RunSummaryProps } from "../view.tsx";

export function RunSummary({ output }: RunSummaryProps<SearchOutput>) {
  if (!output) return <span className="text-muted-foreground">–</span>;
  const c = crowding(output);
  return (
    <span>
      {output.resultCount} apps · {c.established} of the top {c.top} established
    </span>
  );
}
