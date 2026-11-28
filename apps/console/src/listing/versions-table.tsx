import type { ListingState } from "@piggy/listing";
import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Checkbox } from "@piggy/ui/components/checkbox";
import { createColumnHelper } from "@tanstack/react-table";
import type { ReactNode } from "react";
import { CopyButton } from "../components/copy-button.tsx";
import { type Columns, DataTable, type features } from "../components/data-table.tsx";
import type { ListingVersion } from "../lib/api.ts";
import { ago } from "../lib/format.ts";

/** A version's row, with what it can do: be edited from, compared, marked live, copied. */
export interface VersionRow {
  version: ListingVersion;
  /** How many of the project's terms it covers, of how many. */
  covered: number;
  of: number;
  editing: boolean;
  picked: boolean;
  pick: (on: boolean) => void;
  edit: () => void;
  markLive: () => void;
  marking: boolean;
  exported: () => Promise<string>;
}

/** Each state's badge. */
const stateBadges: Record<ListingState, "default" | "secondary" | "outline"> = {
  draft: "outline",
  submitted: "secondary",
  live: "default",
  retired: "outline",
};

const helper = createColumnHelper<typeof features, VersionRow>();

const columns: Columns<VersionRow> = helper.columns([
  helper.display({
    id: "compare",
    header: () => <span className="sr-only">Compare</span>,
    cell: ({ row }) => (
      <Checkbox
        aria-label={`Compare version ${row.original.version.number}`}
        checked={row.original.picked}
        onCheckedChange={row.original.pick}
      />
    ),
  }),
  helper.display({
    id: "version",
    header: "Version",
    meta: { pinned: true },
    cell: ({ row }) => (
      <span className="flex flex-col gap-0.5 whitespace-nowrap">
        <span className="font-medium">
          {row.original.version.number}
          {row.original.editing && <span className="text-muted-foreground"> · editing</span>}
        </span>
        <span className="text-xs text-muted-foreground">{ago(row.original.version.createdAt)}</span>
      </span>
    ),
  }),
  helper.display({
    id: "state",
    header: "State",
    cell: ({ row }) => (
      <Badge variant={stateBadges[row.original.version.state]}>{row.original.version.state}</Badge>
    ),
  }),
  helper.display({
    id: "covers",
    header: "Covers",
    cell: ({ row }) => (
      <span className="whitespace-nowrap">
        {row.original.covered} of {row.original.of} terms
      </span>
    ),
  }),
  helper.display({
    id: "note",
    header: "Note",
    cell: ({ row }) => (
      <span className="text-muted-foreground">{row.original.version.note || "–"}</span>
    ),
  }),
  helper.display({
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row }) => (
      <span className="flex items-center justify-end gap-2">
        <Button
          variant="ghost"
          size="sm"
          disabled={row.original.editing}
          onClick={row.original.edit}
        >
          Edit from this
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={row.original.version.state === "live" || row.original.marking}
          onClick={row.original.markLive}
        >
          Mark live
        </Button>
        <CopyButton
          text={row.original.exported}
          label="Copy for App Store Connect"
          name={`Copy version ${row.original.version.number} for App Store Connect`}
        />
      </span>
    ),
  }),
]);

/** A listing's versions, newest first. Two picked are compared beneath. */
export function VersionsTable({ rows, empty }: { rows: VersionRow[]; empty: ReactNode }) {
  return <DataTable columns={columns} data={rows} empty={empty} />;
}
