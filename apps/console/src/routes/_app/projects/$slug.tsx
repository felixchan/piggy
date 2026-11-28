import type { NewProject } from "@piggy/core";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ConnectionsSection } from "../../../components/connections.tsx";
import { ImportsSection } from "../../../components/imports.tsx";
import { Page, Section } from "../../../components/page.tsx";
import { ProjectForm } from "../../../components/project-form.tsx";
import { RunTable } from "../../../components/run-table.tsx";
import { ThemeTokens } from "../../../components/theme-tokens.tsx";
import { WatchTable } from "../../../components/watch-table.tsx";
import { api, issuesOf, read } from "../../../lib/api.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/projects/$slug")({ component: ProjectPage });

function ProjectPage() {
  const { slug } = Route.useParams();
  const queryClient = useQueryClient();
  const { data: project } = useQuery(queries.project(slug));
  const { data: watches = [] } = useQuery(queries.watches(slug));
  const { data: runs } = useQuery(queries.runs({ project: slug, limit: 10 }));
  const save = useMutation({
    mutationFn: ({ slug: _, ...json }: NewProject) =>
      read(api.projects[":slug"].$patch({ param: { slug }, json })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["projects"] }),
  });

  if (!project) return <Page title={slug}>{<Skeleton className="h-40" />}</Page>;

  return (
    <Page
      title={
        <span className="flex items-center gap-2">
          <ProjectDot hue={project.hue} className="size-3" />
          {project.name}
        </span>
      }
      description="Its context pre-fills every tool. Its watches, runs and connections are below."
      actions={
        <>
          <Button variant="outline" render={<Link to="/projects/$slug/terms" params={{ slug }} />}>
            Terms
          </Button>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/listing" params={{ slug }} />}
          >
            Listing
          </Button>
          <Button variant="outline" render={<Link to="/projects/$slug/links" params={{ slug }} />}>
            Links
          </Button>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/numbers" params={{ slug }} />}
          >
            Numbers
          </Button>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/changes" params={{ slug }} />}
          >
            Changes
          </Button>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/moments" params={{ slug }} />}
          >
            Moments
          </Button>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/creators" params={{ slug }} />}
          >
            Creators
          </Button>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/payouts" params={{ slug }} />}
          >
            Payouts
          </Button>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/outreach" params={{ slug }} />}
          >
            Outreach
          </Button>
        </>
      }
    >
      <Section title="Watches">
        <WatchTable watches={watches} />
      </Section>
      <Section title="Recent runs">
        <RunTable runs={runs?.runs ?? []} />
      </Section>
      <ConnectionsSection slug={slug} />
      <Section
        title="Creator program"
        actions={
          <Button
            variant="outline"
            size="sm"
            render={<Link to="/projects/$slug/program" params={{ slug }} />}
          >
            Program
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">
          The menu agents propose creators' deals from, the plan the offers open, and the hold
          before earnings are paid.
        </p>
      </Section>
      <ImportsSection slug={slug} />
      <Section title="Settings">
        <ThemeTokens theme={project.theme} />
      </Section>
      <Section title="Context">
        <Card className="max-w-2xl">
          <CardContent>
            <ProjectForm
              key={project.updatedAt}
              initial={project}
              slugFixed
              pending={save.isPending}
              issues={issuesOf(save.error)}
              submitLabel={save.isSuccess ? "Saved" : "Save"}
              onSubmit={(next) => save.mutate(next)}
            />
          </CardContent>
        </Card>
      </Section>
    </Page>
  );
}
