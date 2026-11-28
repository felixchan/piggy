import { runIsActive } from "@piggy/core";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@piggy/ui/components/card";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { RotateCwIcon } from "lucide-react";
import { useState } from "react";
import { Choice } from "../../../components/choice.tsx";
import { Page, Section } from "../../../components/page.tsx";
import { RunStatus } from "../../../components/run-status.tsx";
import { api, type Run, read } from "../../../lib/api.ts";
import { ago, took, when } from "../../../lib/format.ts";
import { queries } from "../../../lib/queries.ts";
import { inputLabel, viewOf } from "../../../tools/index.ts";

export const Route = createFileRoute("/_app/runs/$runId")({ component: RunPage });

function Facts({ run }: { run: Run }) {
  const facts: [string, string][] = [
    ["Queued", when(run.queuedAt)],
    ["Started", run.startedAt ? when(run.startedAt) : "–"],
    ["Took", took(run.startedAt, run.finishedAt)],
    ["Attempts", String(run.attempts)],
    ["Trigger", run.trigger === "watch" ? "A watch" : "By hand"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-5">
      {facts.map(([label, value]) => (
        <div key={label} className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function FileIntoProject({ run }: { run: Run }) {
  const queryClient = useQueryClient();
  const { data: projects = [] } = useQuery(queries.projects());
  const [chosen, setChosen] = useState(run.projectId ?? projects[0]?.id ?? "");
  const file = useMutation({
    mutationFn: (projectId: string) =>
      read(api.runs[":id"].$patch({ param: { id: run.id }, json: { projectId } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["runs"] }),
  });
  const current = projects.find((p) => p.id === run.projectId);
  if (projects.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {current && (
        <span className="flex items-center gap-1.5 text-sm">
          <ProjectDot hue={current.hue} />
          Filed in {current.name}
        </span>
      )}
      <Choice
        label="Project to file into"
        value={chosen}
        options={projects.map((p) => ({ value: p.id, label: p.name, hue: p.hue }))}
        onChange={setChosen}
      />
      <Button
        variant="outline"
        disabled={file.isPending || chosen === "" || chosen === run.projectId}
        onClick={() => file.mutate(chosen)}
      >
        File into a project
      </Button>
    </div>
  );
}

function RunPage() {
  const { runId } = Route.useParams();
  const navigate = useNavigate();
  const { data: run } = useQuery(queries.run(runId));
  const { data: tools = [] } = useQuery(queries.tools(undefined));
  const succeeded = run?.status === "succeeded";
  const { data: previous } = useQuery({ ...queries.previous(runId), enabled: succeeded });
  const view = run ? viewOf(run.toolId) : undefined;
  const { data: history } = useQuery({
    ...queries.history(runId),
    enabled: succeeded && view?.readsHistory === true,
  });
  const again = useMutation({
    mutationFn: (of: Run) =>
      read(
        api.runs.$post({
          json: { toolId: of.toolId, input: of.input, projectId: of.projectId ?? undefined },
        }),
      ),
    onSuccess: ({ run: made }) => navigate({ to: "/runs/$runId", params: { runId: made.id } }),
  });

  if (!run) return <Page title="Run">{<Skeleton className="h-40" />}</Page>;
  const tool = tools.find((t) => t.id === run.toolId);

  return (
    <Page
      title={`${tool?.title ?? run.toolId}: ${inputLabel(run.toolId, run.input)}`}
      description={<RunStatus status={run.status} />}
      actions={
        <Button disabled={again.isPending} onClick={() => again.mutate(run)}>
          <RotateCwIcon />
          Run again
        </Button>
      }
    >
      <Card>
        <CardContent className="flex flex-col gap-4">
          <Facts run={run} />
          {run.error && (
            <p className="text-sm text-destructive">
              {run.status === "failed"
                ? "Failed: "
                : "The last attempt failed, and it will retry: "}
              {run.error}
            </p>
          )}
          <FileIntoProject key={run.projectId ?? "none"} run={run} />
        </CardContent>
      </Card>
      {runIsActive[run.status] && (
        <p className="text-sm text-muted-foreground">This page follows the run until it ends.</p>
      )}
      {succeeded && view && (
        <Section
          title={
            previous ? (
              <>
                Compared with the same input{" "}
                <Link
                  to="/runs/$runId"
                  params={{ runId: previous.id }}
                  className="underline underline-offset-4"
                >
                  {ago(previous.queuedAt)}
                </Link>
              </>
            ) : (
              "The first run of this input"
            )
          }
        >
          <Card>
            <CardHeader>
              <CardTitle>Result</CardTitle>
            </CardHeader>
            <CardContent>
              {view.result({
                output: run.output,
                previous: previous?.output ?? null,
                history: history?.map((past) => past.output) ?? null,
              })}
            </CardContent>
          </Card>
        </Section>
      )}
    </Page>
  );
}
