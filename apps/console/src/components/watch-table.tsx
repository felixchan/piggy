import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Switch } from "@piggy/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { createColumnHelper } from "@tanstack/react-table";
import { api, type Project, read, type ToolInfo, type WatchListed } from "../lib/api.ts";
import { ago } from "../lib/format.ts";
import { queries } from "../lib/queries.ts";
import { type Columns, DataTable, type features } from "./data-table.tsx";

interface Row {
  watch: WatchListed;
  tool: ToolInfo | undefined;
  project: Project | undefined;
}

const helper = createColumnHelper<typeof features, Row>();

function EnabledSwitch({ watch }: { watch: WatchListed }) {
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: (enabled: boolean) =>
      read(api.watches[":id"].$patch({ param: { id: watch.id }, json: { enabled } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["watches"] }),
  });
  return (
    <Switch
      aria-label={`${watch.name}: ${watch.enabled ? "on" : "off"}`}
      checked={toggle.isPending ? toggle.variables : watch.enabled}
      onCheckedChange={(enabled) => toggle.mutate(enabled)}
    />
  );
}

const columns: Columns<Row> = helper.columns([
  helper.display({
    id: "name",
    header: "Watch",
    cell: ({ row }) => (
      <Link
        to="/watches/$watchId"
        params={{ watchId: row.original.watch.id }}
        className="whitespace-nowrap font-medium hover:underline"
      >
        {row.original.watch.name}
      </Link>
    ),
  }),
  helper.display({
    id: "tool",
    header: "Tool",
    cell: ({ row }) => (
      <span className="whitespace-nowrap">
        {row.original.tool?.title ?? row.original.watch.toolId} · {row.original.watch.inputs.length}{" "}
        inputs
      </span>
    ),
  }),
  helper.display({
    id: "schedule",
    header: "Schedule",
    cell: ({ row }) => (
      <span className="whitespace-nowrap font-mono text-xs">
        {row.original.watch.cron} · {row.original.watch.timezone}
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
    id: "last",
    header: "Last fired",
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-muted-foreground">
        {row.original.watch.lastFiredAt ? ago(row.original.watch.lastFiredAt) : "Never"}
      </span>
    ),
  }),
  helper.display({
    id: "enabled",
    header: "On",
    cell: ({ row }) => <EnabledSwitch watch={row.original.watch} />,
  }),
]);

/** Watches as a data table, each with its last firing and its switch. */
export function WatchTable({ watches }: { watches: WatchListed[] }) {
  const { data: tools = [] } = useQuery(queries.tools(undefined));
  const { data: projects = [] } = useQuery(queries.projects());
  const rows = watches.map((watch) => ({
    watch,
    tool: tools.find((t) => t.id === watch.toolId),
    project: projects.find((p) => p.id === watch.projectId),
  }));
  return <DataTable columns={columns} data={rows} empty="No watches yet." />;
}
