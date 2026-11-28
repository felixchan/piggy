import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@piggy/ui/components/table";
import { cn } from "@piggy/ui/lib/utils";
import {
  type ColumnDef,
  createSortedRowModel,
  type RowData,
  rowSortingFeature,
  type SortDirection,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { ArrowDownIcon, ArrowUpIcon, ChevronsUpDownIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The console's tables. The api filters and pages. A `sortable` table sorts
 * in the browser by any column with an accessor when its header is pressed;
 * a display column never sorts. A column's meta can pin it, so it stays put
 * as a narrow table scrolls sideways.
 */
export const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { basic: sortFn_basic, alphanumeric: sortFn_alphanumeric },
  columnMeta: {} as { pinned?: boolean },
});
export type Columns<T extends RowData> = ColumnDef<typeof features, T>[];

const pinned = "sticky left-0 z-10 bg-background";

const sortIcons: Record<SortDirection | "none", typeof ArrowUpIcon> = {
  asc: ArrowUpIcon,
  desc: ArrowDownIcon,
  none: ChevronsUpDownIcon,
};
const ariaSort = { asc: "ascending", desc: "descending", none: "none" } as const;

/** shadcn's data table: TanStack Table's model drawn with the kit's table. */
export function DataTable<T extends RowData>({
  columns,
  data,
  empty,
  sortable = false,
}: {
  columns: Columns<T>;
  data: T[];
  empty: ReactNode;
  sortable?: boolean;
}) {
  const table = useTable({ features, columns, data, enableSorting: sortable });
  const rows = table.getRowModel().rows;
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                const { column } = header;
                const sorted = column.getIsSorted() || "none";
                const SortIcon = sortIcons[sorted];
                const title = header.isPlaceholder ? null : <table.FlexRender header={header} />;
                return (
                  <TableHead
                    key={header.id}
                    aria-sort={column.getCanSort() ? ariaSort[sorted] : undefined}
                    className={cn(column.columnDef.meta?.pinned && pinned)}
                  >
                    {column.getCanSort() ? (
                      <button
                        type="button"
                        onClick={column.getToggleSortingHandler()}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        {title}
                        <SortIcon className="size-3.5 text-muted-foreground" />
                      </button>
                    ) : (
                      title
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="h-20 text-center text-muted-foreground"
              >
                {empty}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.id}>
                {row.getAllCells().map((cell) => (
                  <TableCell
                    key={cell.id}
                    className={cn(cell.column.columnDef.meta?.pinned && pinned)}
                  >
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
