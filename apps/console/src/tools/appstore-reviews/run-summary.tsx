import { complaints, type ReviewsOutput, wishes } from "@piggy/tool-appstore-reviews";
import { counted } from "../../lib/format.ts";
import type { RunSummaryProps } from "../view.tsx";

export function RunSummary({ output }: RunSummaryProps<ReviewsOutput>) {
  if (!output) return <span className="text-muted-foreground">–</span>;
  const { reviews } = output;
  return (
    <span>
      {counted(reviews.length, "review", "reviews")} ·{" "}
      {counted(complaints(reviews).length, "complaint", "complaints")} ·{" "}
      {counted(wishes(reviews).length, "wish", "wishes")}
    </span>
  );
}
