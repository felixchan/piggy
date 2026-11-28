import { Button } from "@piggy/ui/components/button";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { createColumnHelper } from "@tanstack/react-table";
import { PlusIcon } from "lucide-react";
import { type Columns, DataTable, type features } from "../../../components/data-table.tsx";
import { Page } from "../../../components/page.tsx";
import type { Project } from "../../../lib/api.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/projects/")({ component: Projects });

const helper = createColumnHelper<typeof features, Project>();
const columns: Columns<Project> = helper.columns([
  helper.display({
    id: "name",
    header: "Project",
    cell: ({ row }) => (
      <Link
        to="/projects/$slug"
        params={{ slug: row.original.slug }}
        className="flex items-center gap-2 whitespace-nowrap font-medium hover:underline"
      >
        <ProjectDot hue={row.original.hue} />
        {row.original.name}
      </Link>
    ),
  }),
  helper.accessor("slug", { header: "Slug" }),
  helper.display({
    id: "countries",
    header: "Countries",
    cell: ({ row }) => row.original.context.countries.join(", ") || "–",
  }),
  helper.display({
    id: "terms",
    header: "Terms",
    cell: ({ row }) => row.original.context.terms.length,
  }),
]);

function Projects() {
  const { data: projects = [] } = useQuery(queries.projects());
  return (
    <Page
      title="Projects"
      description="Optional context: a project pre-fills every tool with its own countries, app and terms."
      actions={
        <Button render={<Link to="/projects/new" />}>
          <PlusIcon />
          New project
        </Button>
      }
    >
      <DataTable columns={columns} data={projects} empty="No projects yet." />
    </Page>
  );
}
