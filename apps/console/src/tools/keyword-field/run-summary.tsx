import { KEYWORD_FIELD_LIMIT, type KeywordFieldOutput } from "@piggy/tool-keyword-field";
import type { RunSummaryProps } from "../view.tsx";

export function RunSummary({ output }: RunSummaryProps<KeywordFieldOutput>) {
  if (!output) return <span className="text-muted-foreground">–</span>;
  const covered = output.coverage.filter((c) => c.covered).length;
  return (
    <span>
      {output.length} of {KEYWORD_FIELD_LIMIT} · {covered} of {output.coverage.length} terms covered
    </span>
  );
}
