import { Badge } from "@piggy/ui/components/badge";
import { Link } from "@tanstack/react-router";
import { createColumnHelper, type Row } from "@tanstack/react-table";
import type { ReactNode } from "react";
import { type Columns, DataTable, type features } from "../components/data-table.tsx";
import type { BoardRow } from "../lib/api.ts";
import { ago, number } from "../lib/format.ts";

/** Any of a row's cells: "not run", or what its run says. */
export type Cell<T> =
  | { kind: "not run" }
  | { kind: "run"; run: { id: string; at: string }; stale: boolean; value: T };

export type ValueOf<K extends keyof BoardRow> = BoardRow[K] extends Cell<infer T> ? T : never;

/** A cell as the board draws it: linked to its run, with the run's age once it is stale. */
export function RunCell<T>({
  cell,
  children,
}: {
  cell: Cell<T>;
  children: (value: T) => ReactNode;
}) {
  if (cell.kind === "not run") return <span className="text-muted-foreground">not run</span>;
  return (
    <Link
      to="/runs/$runId"
      params={{ runId: cell.run.id }}
      className="flex flex-col gap-0.5 hover:underline"
    >
      {children(cell.value)}
      {cell.stale && <span className="text-xs text-muted-foreground">{ago(cell.run.at)}</span>}
    </Link>
  );
}

/** A term's place among the suggestions for it. */
export const position = (value: number | null) =>
  value === null ? <span className="text-muted-foreground">not suggested</span> : `at ${value}`;

export function Crowding({ value }: { value: ValueOf<"crowding"> }) {
  if (value.medianRatingCount === null) {
    return <span className="text-muted-foreground">no apps</span>;
  }
  return (
    <span>
      {value.established} of {value.top} established
      <span className="block text-xs text-muted-foreground">
        median {number(Math.round(value.medianRatingCount))} ratings
      </span>
    </span>
  );
}

function WhoRanks({ value }: { value: ValueOf<"ranks"> }) {
  return (
    <span className="flex flex-col gap-0.5">
      {value.top.map((app) => (
        <span key={app.appId} className="flex items-center gap-1.5">
          <span className="max-w-48 truncate">
            {app.rank}. {app.name}
          </span>
          {app.competitor && <Badge variant="secondary">competitor</Badge>}
        </span>
      ))}
      {value.own && (
        <span className="text-xs text-muted-foreground">
          {value.own.rank === null
            ? `Yours: not in the top ${value.own.of}`
            : `Yours: at ${value.own.rank}`}
        </span>
      )}
    </span>
  );
}

const both = (value: ValueOf<"both">) => (
  <span>
    {value.term ? "yes" : "no"}
    <span className="block text-xs text-muted-foreground">{number(value.count)} shared</span>
  </span>
);

/** A cell's sort keys, compared first to last; a cell that was not run sorts last. */
const keysOf =
  <K extends keyof BoardRow>(column: K, keys: (value: ValueOf<K>) => number[]) =>
  (row: BoardRow): number[] | undefined => {
    const cell = row[column] as Cell<ValueOf<K>>;
    return cell.kind === "run" ? keys(cell.value) : undefined;
  };

const byKeys = (
  a: Row<typeof features, BoardRow>,
  b: Row<typeof features, BoardRow>,
  id: string,
) => {
  const x = a.getValue<number[]>(id);
  const y = b.getValue<number[]>(id);
  const at = x.findIndex((key, i) => key !== y[i]);
  return at === -1 ? 0 : (x[at] ?? 0) < (y[at] ?? 0) ? -1 : 1;
};

const NEVER = Number.POSITIVE_INFINITY;

const helper = createColumnHelper<typeof features, BoardRow>();

/** A column read from one cell, sorted by its keys. */
const cellColumn = <K extends keyof BoardRow>(
  column: K,
  header: string,
  keys: (value: ValueOf<K>) => number[],
  show: (value: ValueOf<K>) => ReactNode,
) =>
  helper.accessor(keysOf(column, keys), {
    id: column,
    header,
    sortFn: byKeys,
    sortUndefined: "last",
    sortDescFirst: false,
    cell: ({ row }) => <RunCell cell={row.original[column] as Cell<ValueOf<K>>}>{show}</RunCell>,
  });

const columns: Columns<BoardRow> = helper.columns([
  helper.accessor("term", {
    header: "Term",
    sortFn: "alphanumeric",
    meta: { pinned: true },
    cell: ({ row }) => <span className="font-medium">{row.original.term}</span>,
  }),
  helper.accessor("country", { header: "Country", sortFn: "alphanumeric" }),
  cellColumn("store", "Store suggests", (value) => [value ?? NEVER], position),
  cellColumn(
    "crowding",
    "Crowding",
    (value) => [value.established, value.medianRatingCount ?? -1],
    (value) => <Crowding value={value} />,
  ),
  cellColumn(
    "ranks",
    "Who ranks",
    // The project's own rank first, then how many competitors are in the top.
    (value) => [
      value.own ? (value.own.rank ?? value.own.of + 1) : NEVER,
      -value.top.filter((app) => app.competitor).length,
    ],
    (value) => <WhoRanks value={value} />,
  ),
  cellColumn("web", "Web asks", (value) => [value ?? NEVER], position),
  cellColumn("both", "Both", (value) => [value.term ? 0 : 1, -value.count], both),
]);

/** The board: a row per term and country, sortable by any column, the term pinned. */
export function BoardTable({ rows, empty }: { rows: BoardRow[]; empty: ReactNode }) {
  return <DataTable columns={columns} data={rows} empty={empty} sortable />;
}
