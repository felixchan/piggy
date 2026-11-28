import { Card, CardContent } from "@piggy/ui/components/card";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { Page } from "../../../components/page.tsx";
import { api, issuesOf, read } from "../../../lib/api.ts";
import { useChosenProject } from "../../../lib/chosen-project.ts";
import { queries } from "../../../lib/queries.ts";
import { viewOf } from "../../../tools/index.ts";

/**
 * A link can carry an input to start from (`?input=`), laid over what the
 * chosen project fills in. The tool's own schema checks it when it runs.
 */
const ToolSearch = z.object({
  input: z.record(z.string(), z.unknown()).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/tools/$toolId")({
  validateSearch: ToolSearch,
  component: ToolPage,
});

function ToolPage() {
  const { toolId } = Route.useParams();
  const { input: linked } = Route.useSearch();
  const { slug, project } = useChosenProject();
  const { data: tools } = useQuery(queries.tools(slug));
  const navigate = useNavigate();
  const tool = tools?.find((t) => t.id === toolId);
  const view = viewOf(toolId);
  const run = useMutation({
    mutationFn: (input: unknown) =>
      read(api.runs.$post({ json: { toolId, input, projectId: project?.id } })),
    onSuccess: ({ run }) => navigate({ to: "/runs/$runId", params: { runId: run.id } }),
  });

  if (!tool || !view) return <Page title={toolId}>{tools ? "No such tool." : null}</Page>;

  return (
    <Page
      title={tool.title}
      description={project ? `${tool.summary} Pre-filled from ${project.name}.` : tool.summary}
    >
      <Card className="max-w-2xl">
        <CardContent>
          <div key={`${slug ?? "none"}:${JSON.stringify(linked ?? {})}`}>
            {view.inputForm({
              prefill: { ...tool.prefill, ...linked },
              pending: run.isPending,
              issues: issuesOf(run.error),
              onRun: (input) => run.mutate(input),
            })}
          </div>
        </CardContent>
      </Card>
    </Page>
  );
}
