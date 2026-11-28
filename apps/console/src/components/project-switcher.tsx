import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@piggy/ui/components/dropdown-menu";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@piggy/ui/components/sidebar";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronsUpDownIcon, CircleDashedIcon, PlusIcon } from "lucide-react";
import { useChosenProject } from "../lib/chosen-project.ts";
import { queries } from "../lib/queries.ts";

/** The project switcher: "No project" by default; the choice lives in `?project=`. */
export function ProjectSwitcher() {
  const { project } = useChosenProject();
  const { data: projects = [] } = useQuery(queries.projects());
  const navigate = useNavigate();
  const choose = (slug: string | undefined) =>
    navigate({ to: ".", search: (prev) => ({ ...prev, project: slug }) });

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<SidebarMenuButton size="lg" aria-label="Choose a project" />}
          >
            <div className="flex size-8 items-center justify-center rounded-lg border bg-background">
              {project ? (
                <ProjectDot hue={project.hue} className="size-2.5" />
              ) : (
                <CircleDashedIcon className="size-4 text-muted-foreground" />
              )}
            </div>
            <div className="grid flex-1 text-left leading-tight">
              <span className="truncate font-semibold">Piggy</span>
              <span className="truncate text-xs text-muted-foreground">
                {project?.name ?? "No project"}
              </span>
            </div>
            <ChevronsUpDownIcon className="ml-auto size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56" align="start">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Project</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => choose(undefined)}>
                <CircleDashedIcon className="text-muted-foreground" />
                No project
              </DropdownMenuItem>
              {projects.map((p) => (
                <DropdownMenuItem key={p.id} onClick={() => choose(p.slug)}>
                  <ProjectDot hue={p.hue} />
                  {p.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link to="/projects/new" />}>
              <PlusIcon />
              New project
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
