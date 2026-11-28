import { gather, type MomentsOutput } from "@piggy/tool-moments";
import { MomentList } from "../../components/moment-list.tsx";
import { country, shortDay } from "../../lib/format.ts";
import type { ResultViewProps } from "../view.tsx";

/** What this tool cannot know, said once on every result. */
const LIMITS =
  "Public holidays are the whole country's, from a maintained library; a state's own are left out. An awareness day is only as right as its row, each checked against its organisation's page.";

export function ResultView({ output }: ResultViewProps<MomentsOutput>) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        {country(output.country)}, {shortDay(output.from)} to {shortDay(output.until)}.
      </p>
      <MomentList moments={gather(output.moments)} empty="No moments in this window." />
      <p className="text-xs text-muted-foreground">{LIMITS}</p>
    </div>
  );
}
