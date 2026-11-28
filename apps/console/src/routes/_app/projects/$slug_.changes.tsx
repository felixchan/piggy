import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChartLineIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { AskForm, NewChangeForm } from "../../../changes/forms.tsx";
import { ExperimentResult } from "../../../changes/result.tsx";
import { Page, Section } from "../../../components/page.tsx";
import { api, type ChangeInfo, type ChangesPage, read, reasonOf } from "../../../lib/api.ts";
import { kindTitles } from "../../../lib/changes.ts";
import { shortDay } from "../../../lib/format.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/projects/$slug_/changes")({
  component: Changes,
});

/** One change: its day, kind, title and note; the questions asked of it beneath; and ways to ask or remove. */
function ChangeRow({
  slug,
  change,
  page,
}: {
  slug: string;
  change: ChangeInfo;
  page: ChangesPage;
}) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].changes[":id"].$delete({ param: { slug, id: change.id } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queries.changes(slug).queryKey }),
  });
  const asked = change.experiments.length > 0;
  return (
    <li aria-label={change.title} className="flex flex-col gap-3 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-muted-foreground tabular-nums">{shortDay(change.day)}</span>
        <Badge variant="secondary">{kindTitles[change.kind]}</Badge>
        <span className="font-medium">{change.title}</span>
        {change.ref && <span className="text-xs text-muted-foreground">recorded by Piggy</span>}
        <span className="ml-auto flex gap-1">
          <Button variant="outline" size="sm" onClick={() => setAsking(true)} disabled={asking}>
            Ask a question
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={asked || remove.isPending}
            title={asked ? "Remove its questions first." : undefined}
            onClick={() => {
              if (window.confirm(`Remove the change "${change.title}"?`)) remove.mutate();
            }}
          >
            Remove
          </Button>
        </span>
      </div>
      {change.note && <p className="text-muted-foreground">{change.note}</p>}
      {remove.error && <p className="text-destructive">{reasonOf(remove.error)}</p>}
      {asking && (
        <Card size="sm">
          <CardContent>
            <AskForm
              slug={slug}
              changeId={change.id}
              filters={page.filters}
              onDone={() => setAsking(false)}
            />
          </CardContent>
        </Card>
      )}
      {asked && (
        <ul aria-label={`Questions of ${change.title}`} className="divide-y rounded-lg border">
          {change.experiments.map((experiment) => (
            <ExperimentResult
              key={experiment.id}
              slug={slug}
              experiment={experiment}
              minReadable={page.minReadable}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * A project's changes, newest first: what was done that could move its
 * numbers, and beneath each the questions asked of it, each answered from
 * the ledger with the verdict, the two fractions, the difference and its
 * interval, and the caveat.
 */
function Changes() {
  const { slug } = Route.useParams();
  const [adding, setAdding] = useState(false);
  const { data: project } = useQuery(queries.project(slug));
  const { data: page } = useQuery(queries.changes(slug));

  if (!project || !page) return <Page title="Changes">{<Skeleton className="h-40" />}</Page>;

  return (
    <Page
      title={
        <span className="flex items-center gap-2">
          <ProjectDot hue={project.hue} className="size-3" />
          {project.name} · Changes
        </span>
      }
      description="Everything done to the project that could move its numbers, and whether it made a difference. Before and after is never a controlled test, so each answer says so."
      actions={
        <>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/numbers" params={{ slug }} />}
          >
            <ChartLineIcon />
            Numbers
          </Button>
          <Button onClick={() => setAdding(true)} disabled={adding}>
            <PlusIcon />
            Add a change
          </Button>
        </>
      }
    >
      {adding && (
        <Section title="Add a change">
          <Card className="max-w-3xl">
            <CardContent>
              <NewChangeForm slug={slug} onDone={() => setAdding(false)} />
            </CardContent>
          </Card>
        </Section>
      )}
      <Section title="Changes">
        {page.changes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None yet. Marking a listing version live records one here; add anything else by hand.
          </p>
        ) : (
          <ul aria-label="Changes" className="divide-y rounded-lg border">
            {page.changes.map((change) => (
              <ChangeRow key={change.id} slug={slug} change={change} page={page} />
            ))}
          </ul>
        )}
      </Section>
    </Page>
  );
}
