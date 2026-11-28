import type { MomentsOutput } from "@piggy/tool-moments";
import { counted, shortDay } from "../../lib/format.ts";
import type { RunSummaryProps } from "../view.tsx";

export function RunSummary({ output }: RunSummaryProps<MomentsOutput>) {
  if (!output) return <span className="text-muted-foreground">–</span>;
  const [next] = output.moments;
  return (
    <span>
      {counted(output.moments.length, "moment", "moments")}
      {next && ` · first: ${next.name}, ${shortDay(next.date)}`}
    </span>
  );
}
