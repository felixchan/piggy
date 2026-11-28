import { importIsActive } from "@piggy/core";
import { Button } from "@piggy/ui/components/button";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { Spinner } from "@piggy/ui/components/spinner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type ImportInfo, read, reasonOf } from "../lib/api.ts";
import { ago } from "../lib/format.ts";
import { importDetail, scheduleLine } from "../lib/imports.ts";
import { queries } from "../lib/queries.ts";
import { Section } from "./page.tsx";
import { RunStatus } from "./run-status.tsx";

/** One source: when it imports, its latest import, and Run now. It stacks on a phone. */
function ImportRow({ slug, row }: { slug: string; row: ImportInfo }) {
  const queryClient = useQueryClient();
  const run = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].imports[":source"].$post({ param: { slug, source: row.source } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queries.imports(slug).queryKey }),
  });
  const { last } = row;
  const active = last !== null && importIsActive[last.status];
  const refused = reasonOf(run.error);

  return (
    <li
      aria-label={row.title}
      className="flex flex-col gap-3 p-3 text-sm sm:flex-row sm:items-start sm:gap-4"
    >
      <div className="flex flex-col gap-1 sm:w-1/3">
        <p className="font-medium">{row.title}</p>
        <p className="text-muted-foreground">{scheduleLine(row)}</p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {last ? (
          <>
            <span className="flex flex-wrap items-center gap-2">
              <RunStatus status={last.status} />
              <span className="text-muted-foreground">{ago(last.finishedAt ?? last.queuedAt)}</span>
            </span>
            <span className="text-muted-foreground">{importDetail(last)}</span>
            {last.error && <span className="break-words text-destructive">{last.error}</span>}
          </>
        ) : (
          <span className="text-muted-foreground">Never imported</span>
        )}
      </div>
      <div className="flex flex-col gap-1 sm:items-end">
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={row.runnable !== true || active || run.isPending}
          title={row.runnable === true ? undefined : row.runnable}
          onClick={() => run.mutate()}
        >
          {(run.isPending || active) && <Spinner />}
          Run now
        </Button>
        {refused && <p className="text-destructive">{refused}</p>}
      </div>
    </li>
  );
}

/** A project's imports: what each connection brings into the ledger, and when. */
export function ImportsSection({ slug }: { slug: string }) {
  const { data: rows } = useQuery(queries.imports(slug));
  return (
    <Section title="Imports">
      <p className="text-sm text-muted-foreground">
        What each connection brings into the ledger. A source imports by itself each morning once
        its connection is checked.
      </p>
      {rows ? (
        <ul aria-label="Imports" className="divide-y rounded-lg border">
          {rows.map((row) => (
            <ImportRow key={row.source} slug={slug} row={row} />
          ))}
        </ul>
      ) : (
        <Skeleton className="h-40" />
      )}
    </Section>
  );
}
