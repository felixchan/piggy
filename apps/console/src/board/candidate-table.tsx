import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { createColumnHelper } from "@tanstack/react-table";
import { type Columns, DataTable, type features } from "../components/data-table.tsx";
import type { Candidate } from "../lib/api.ts";
import { counted } from "../lib/format.ts";

/** A candidate row with the one thing it can do: become one of the project's terms. */
interface Row {
  candidate: Candidate;
  add: () => void;
  adding: boolean;
}

const helper = createColumnHelper<typeof features, Row>();

const columns: Columns<Row> = helper.columns([
  helper.display({
    id: "term",
    header: "Term",
    meta: { pinned: true },
    cell: ({ row }) => (
      <span className="flex items-center gap-1.5">
        <span className="font-medium">{row.original.candidate.term}</span>
        {row.original.candidate.both && <Badge variant="secondary">store and web</Badge>}
      </span>
    ),
  }),
  helper.display({
    id: "suggestedBy",
    header: "Suggested by",
    cell: ({ row }) => counted(row.original.candidate.suggestedBy, "run", "runs"),
  }),
  helper.display({
    id: "add",
    header: () => <span className="sr-only">Add</span>,
    cell: ({ row }) => (
      <Button variant="outline" size="sm" disabled={row.original.adding} onClick={row.original.add}>
        Add to terms
      </Button>
    ),
  }),
]);

/**
 * The terms the suggestion runs surfaced that are not yet the project's, the
 * ones both sources suggest first. Adding one moves it up into the board.
 */
export function CandidateTable({
  candidates,
  adding,
  onAdd,
}: {
  candidates: Candidate[];
  adding: string | undefined;
  onAdd: (term: string) => void;
}) {
  const rows = candidates.map((candidate) => ({
    candidate,
    add: () => onAdd(candidate.term),
    adding: adding === candidate.term,
  }));
  return (
    <DataTable columns={columns} data={rows} empty="No suggestions beyond the project's terms." />
  );
}
