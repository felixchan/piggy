import {
  type Collected,
  collect,
  compare,
  ownSuggestions,
  type Suggestions,
  selfRank,
} from "@piggy/suggestions";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@piggy/ui/components/table";
import type { ReactNode } from "react";
import { moveLabel } from "../lib/format.ts";
import type { ResultViewProps, RunSummaryProps } from "../tools/view.tsx";

const selfRankLine = (output: Suggestions) => {
  const position = selfRank(output);
  return position === null
    ? `"${output.term}" is not among its own suggestions.`
    : `"${output.term}" is at position ${position} of its own suggestions.`;
};

function Collection({ collected, queries }: { collected: Collected[]; queries: number }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">
        Across all {queries} queries: {collected.length} distinct suggestions
      </h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10 text-right">#</TableHead>
            <TableHead>Suggestion</TableHead>
            <TableHead className="text-right">Queries</TableHead>
            <TableHead className="text-right">Best</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {collected.map((c) => (
            <TableRow key={c.term}>
              <TableCell className="text-right font-mono text-muted-foreground tabular-nums">
                {c.rank}
              </TableCell>
              <TableCell className="font-medium whitespace-normal">{c.term}</TableCell>
              <TableCell className="text-right tabular-nums">{c.surfacedBy}</TableCell>
              <TableCell className="text-right tabular-nums">{c.bestPosition}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * Any suggestions tool's result: where the term sits, its own suggestions
 * with their moves since the last run, and with `expand` the collected
 * list. `source` names who suggested ("The store"); the tool's own lines
 * follow in `children`.
 */
export function SuggestionsResult({
  output,
  previous,
  source,
  children,
}: ResultViewProps<Suggestions> & { source: string; children?: ReactNode }) {
  const own = ownSuggestions(output);
  const moves = previous ? compare(previous, output) : [];
  const moveOf = new Map(moves.map((m) => [m.key, m.move]));
  const gone = moves.filter((m) => m.move.kind === "gone");
  const expanded = output.queries.length > 1;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">{selfRankLine(output)}</p>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">As people type "{output.term}"</h3>
        {own.length === 0 ? (
          <p className="text-sm text-muted-foreground">{source} suggested nothing.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 text-right">#</TableHead>
                <TableHead>Suggestion</TableHead>
                {previous && <TableHead className="text-right">Move</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {own.map((s) => (
                <TableRow key={s.term}>
                  <TableCell className="text-right font-mono text-muted-foreground tabular-nums">
                    {s.position}
                  </TableCell>
                  <TableCell className="font-medium whitespace-normal">{s.term}</TableCell>
                  {previous && (
                    <TableCell className="text-right font-mono tabular-nums">
                      {moveLabel(moveOf.get(s.term))}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {gone.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Gone since the last run: {gone.map((m) => m.key).join(", ")}.
          </p>
        )}
      </div>
      {expanded && <Collection collected={collect(output)} queries={output.queries.length} />}
      {children}
    </div>
  );
}

/** Any suggestions tool's run, in one line. */
export function SuggestionsSummary({ output }: RunSummaryProps<Suggestions>) {
  if (!output) return <span className="text-muted-foreground">–</span>;
  const position = selfRank(output);
  const found =
    output.queries.length > 1
      ? `${collect(output).length} distinct across ${output.queries.length} queries`
      : `${ownSuggestions(output).length} suggestions`;
  return (
    <span>
      {found} · {position === null ? "the term is not suggested" : `the term at ${position}`}
    </span>
  );
}
