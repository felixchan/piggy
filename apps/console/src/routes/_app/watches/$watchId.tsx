import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PauseIcon, PlayIcon, Trash2Icon } from "lucide-react";
import { Page, Section } from "../../../components/page.tsx";
import { RunTable } from "../../../components/run-table.tsx";
import { api, read } from "../../../lib/api.ts";
import { when } from "../../../lib/format.ts";
import { queries } from "../../../lib/queries.ts";
import { inputLabel } from "../../../tools/index.ts";

export const Route = createFileRoute("/_app/watches/$watchId")({ component: WatchPage });

function WatchPage() {
  const { watchId } = Route.useParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data } = useQuery(queries.watch(watchId));
  const { data: projects = [] } = useQuery(queries.projects());
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["watches"] });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) =>
      read(api.watches[":id"].$patch({ param: { id: watchId }, json: { enabled } })),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => read(api.watches[":id"].$delete({ param: { id: watchId } })),
    onSuccess: async () => {
      await refresh();
      await navigate({ to: "/watches" });
    },
  });

  if (!data) return <Page title="Watch">{<Skeleton className="h-40" />}</Page>;
  const { watch, firings } = data;
  const project = projects.find((p) => p.id === watch.projectId);

  return (
    <Page
      title={watch.name}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <Badge variant={watch.enabled ? "default" : "outline"}>
            {watch.enabled ? "On" : "Off"}
          </Badge>
          <span className="font-mono text-xs">
            {watch.cron} · {watch.timezone}
          </span>
          {project && <span>· {project.name}</span>}
        </span>
      }
      actions={
        <>
          <Button
            variant="outline"
            disabled={toggle.isPending}
            onClick={() => toggle.mutate(!watch.enabled)}
          >
            {watch.enabled ? <PauseIcon /> : <PlayIcon />}
            {watch.enabled ? "Turn off" : "Turn on"}
          </Button>
          <Button
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(`Delete "${watch.name}"? Its runs are kept.`)) remove.mutate();
            }}
          >
            <Trash2Icon />
            Delete
          </Button>
        </>
      }
    >
      <Card>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p className="text-muted-foreground">
            {watch.inputs.length} {watch.inputs.length === 1 ? "input" : "inputs"} at each firing:
          </p>
          <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {watch.inputs.map((input) => (
              <li key={inputLabel(watch.toolId, input)} className="font-mono text-xs">
                {inputLabel(watch.toolId, input)}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {firings.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          It has not fired yet. Schedules fire only while the worker runs.
        </p>
      ) : (
        firings.map((firing) => (
          <Section key={firing.firedAt} title={`Fired ${when(firing.firedAt)}`}>
            <RunTable runs={firing.runs} />
          </Section>
        ))
      )}
    </Page>
  );
}
