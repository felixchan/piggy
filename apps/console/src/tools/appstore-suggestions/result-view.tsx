import type { SuggestionsOutput } from "@piggy/tool-appstore-suggestions";
import { SuggestionsResult } from "../../components/suggestions-result.tsx";
import type { ResultViewProps } from "../view.tsx";

/** What this tool reads, said once on every result. */
const SOURCE =
  "These are the App Store's own suggestions, from the unofficial endpoint the store itself calls as people type.";

export function ResultView(props: ResultViewProps<SuggestionsOutput>) {
  return (
    <SuggestionsResult {...props} source="The store">
      <p className="text-xs text-muted-foreground">{SOURCE}</p>
    </SuggestionsResult>
  );
}
