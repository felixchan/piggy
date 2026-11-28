import { ProjectDot } from "@piggy/ui/components/project-dot";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { createColumnHelper } from "@tanstack/react-table";
import type { Project, Run, ToolInfo } from "../lib/api.ts";
import { ago } from "../lib/format.ts";
import { queries } from "../lib/queries.ts";
import { inputLabel, viewOf } from "../tools/index.ts";
import { type Columns, DataTable, type features } from "./data-table.tsx";
import { RunStatus } from "./run-status.tsx";

interface Row {
  run: Run;
  tool: ToolInfo | undefined;
  project: Project | undefined;
}

const helper = createColumnHelper<typeof features, Row>();

const columns: Columns<Row> = helper.columns([
  helper.display({
    id: "when",
    header: "When",
    cell: ({ row }) => (
      <Link
        to="/runs/$runId"
        params={{ runId: row.original.run.id }}
        className="whitespace-nowrap font-medium hover:underline"
      >
        {ago(row.original.run.queuedAt)}
      </Link>
    ),
  }),
  helper.display({
    id: "tool",
    header: "Tool",
    cell: ({ row }) => (
      <span className="whitespace-nowrap">
        {row.original.tool?.title ?? row.original.run.toolId}
      </span>
    ),
  }),
  helper.display({
    id: "input",
    header: "Input",
    cell: ({ row }) => (
      <span className="whitespace-nowrap">
        {inputLabel(row.original.run.toolId, row.original.run.input)}
      </span>
    ),
  }),
  helper.display({
    id: "project",
    header: "Project",
    cell: ({ row }) =>
      row.original.project ? (
        <span className="flex items-center gap-1.5 whitespace-nowrap">
          <ProjectDot hue={row.original.project.hue} />
          {row.original.project.name}
        </span>
      ) : (
        <span className="text-muted-foreground">–</span>
      ),
  }),
  helper.display({
    id: "status",
    header: "Status",
    cell: ({ row }) => <RunStatus status={row.original.run.status} />,
  }),
  helper.display({
    id: "summary",
    header: "Summary",
    cell: ({ row }) => {
      const view = viewOf(row.original.run.toolId);
      return (
        <span className="whitespace-nowrap text-muted-foreground">
          {view ? view.summary({ output: row.original.run.output }) : "–"}
        </span>
      );
    },
  }),
]);

/** Runs as shadcn's data table: when, tool, input, project, status, the one-line summary. */
export function RunTable({ runs, empty = "No runs yet." }: { runs: Run[]; empty?: string }) {
  const { data: tools = [] } = useQuery(queries.tools(undefined));
  const { data: projects = [] } = useQuery(queries.projects());
  const rows = runs.map((run) => ({
    run,
    tool: tools.find((t) => t.id === run.toolId),
    project: projects.find((p) => p.id === run.projectId),
  }));
  return <DataTable columns={columns} data={rows} empty={empty} />;
}
