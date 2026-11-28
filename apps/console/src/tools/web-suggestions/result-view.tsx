import { appStoreSuggestions } from "@piggy/tool-appstore-suggestions";
import { Suggestions, shared, type WebSuggestionsOutput } from "@piggy/tool-web-suggestions";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { SuggestionsResult } from "../../components/suggestions-result.tsx";
import { ago, country } from "../../lib/format.ts";
import { queries } from "../../lib/queries.ts";
import type { ResultViewProps } from "../view.tsx";

/** What this tool reads, and how Google leans, said once on every result. */
const SOURCE =
  "These are Google's own suggestions, from its unofficial autocomplete. Google localizes them to where the request comes from, not only to the country asked, so a place in them may be the requester's own.";

/**
 * The store's latest suggestions run with the same term and country, and
 * which suggestions both sources share.
 */
function AlsoInTheStore({ output }: { output: WebSuggestionsOutput }) {
  const { data: storeRun } = useQuery(
    queries.latest({ tool: appStoreSuggestions.id, term: output.term, country: output.country }),
  );
  const store = Suggestions.safeParse(storeRun?.output).data;
  if (!storeRun || !store) return null;
  const both = shared(output, store);
  const run = (
    <Link
      to="/runs/$runId"
      params={{ runId: storeRun.id }}
      className="underline underline-offset-4"
    >
      {ago(storeRun.queuedAt)}
    </Link>
  );
  return (
    <p className="text-sm">
      {both.length === 0 ? (
        <>
          The App Store suggests none of these for "{output.term}" in {country(output.country)} (
          {run}).
        </>
      ) : (
        <>
          The App Store suggests {both.length === 1 ? "this one" : `${both.length} of these`} too (
          {run}): {both.join(", ")}.
        </>
      )}
    </p>
  );
}

export function ResultView(props: ResultViewProps<WebSuggestionsOutput>) {
  return (
    <SuggestionsResult {...props} source="Google">
      <AlsoInTheStore output={props.output} />
      <p className="text-xs text-muted-foreground">{SOURCE}</p>
    </SuggestionsResult>
  );
}
