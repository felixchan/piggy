import { NO_PROJECT, RunStatus, runStatuses } from "@piggy/core";
import { Button } from "@piggy/ui/components/button";
import { Input } from "@piggy/ui/components/input";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { SearchIcon } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { Choice, type Option } from "../../../components/choice.tsx";
import { Page } from "../../../components/page.tsx";
import { RunTable } from "../../../components/run-table.tsx";
import { useDebounced } from "../../../lib/debounce.ts";
import { queries } from "../../../lib/queries.ts";

const ANY = "any";

/** The filters live in the URL. `filed` defaults to the chosen project. */
const RunsSearch = z.object({
  tool: z.string().optional().catch(undefined),
  filed: z.string().optional().catch(undefined),
  status: RunStatus.optional().catch(undefined),
  q: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/_app/runs/")({
  validateSearch: RunsSearch,
  component: Runs,
});

const statusOptions: Option<string>[] = [
  { value: ANY, label: "Any status" },
  ...runStatuses.map((s) => ({ value: s, label: s[0]?.toUpperCase() + s.slice(1) })),
];

function Runs() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const filed = search.filed ?? search.project ?? ANY;
  const { data: tools = [] } = useQuery(queries.tools(undefined));
  const { data: projects = [] } = useQuery(queries.projects());
  const [text, setText] = useState(search.q ?? "");

  const setFilter = (patch: Partial<z.infer<typeof RunsSearch>>) =>
    navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true });

  const searchFor = useDebounced((q: string) => setFilter({ q: q.trim() || undefined }), 300);

  const pages = useInfiniteQuery(
    queries.runPages({
      tool: search.tool,
      project: filed === ANY ? undefined : filed,
      status: search.status,
      q: search.q,
      limit: 25,
    }),
  );
  const runs = pages.data?.pages.flatMap((page) => page.runs) ?? [];

  const toolOptions: Option<string>[] = [
    { value: ANY, label: "Any tool" },
    ...tools.map((t) => ({ value: t.id, label: t.title })),
  ];
  const projectOptions: Option<string>[] = [
    { value: ANY, label: "Any project" },
    { value: NO_PROJECT, label: "No project" },
    ...projects.map((p) => ({ value: p.slug, label: p.name, hue: p.hue })),
  ];

  return (
    <Page title="Runs" description="Every use of every tool, kept with its input and its result.">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <SearchIcon className="pointer-events-none absolute top-2 left-2.5 size-4 text-muted-foreground" />
          <Input
            aria-label="Search the inputs"
            placeholder="Search the inputs"
            className="pl-8"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              searchFor(event.target.value);
            }}
          />
        </div>
        <Choice
          label="Tool"
          value={search.tool ?? ANY}
          options={toolOptions}
          onChange={(tool) => setFilter({ tool: tool === ANY ? undefined : tool })}
        />
        <Choice
          label="Project"
          value={filed}
          options={projectOptions}
          onChange={(value) => setFilter({ filed: value })}
        />
        <Choice
          label="Status"
          value={search.status ?? ANY}
          options={statusOptions}
          onChange={(status) =>
            setFilter({ status: status === ANY ? undefined : RunStatus.parse(status) })
          }
        />
      </div>
      <RunTable runs={runs} empty={pages.isPending ? "Loading…" : "No runs match."} />
      {pages.hasNextPage && (
        <div>
          <Button
            variant="outline"
            disabled={pages.isFetchingNextPage}
            onClick={() => pages.fetchNextPage()}
          >
            More
          </Button>
        </div>
      )}
    </Page>
  );
}
