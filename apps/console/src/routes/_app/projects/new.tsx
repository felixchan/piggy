import type { NewProject as NewProjectBody } from "@piggy/core";
import { Card, CardContent } from "@piggy/ui/components/card";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Page } from "../../../components/page.tsx";
import { ProjectForm } from "../../../components/project-form.tsx";
import { api, issuesOf, read } from "../../../lib/api.ts";

export const Route = createFileRoute("/_app/projects/new")({ component: NewProject });

const blank: NewProjectBody = {
  name: "",
  slug: "",
  hue: "sky",
  context: { countries: ["us"], competitors: [], terms: [] },
};

function NewProject() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const create = useMutation({
    mutationFn: (json: NewProjectBody) => read(api.projects.$post({ json })),
    onSuccess: async ({ project }) => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      await navigate({ to: "/projects/$slug", params: { slug: project.slug } });
    },
  });
  return (
    <Page title="New project" description="An app, and what every tool should know about it.">
      <Card className="max-w-2xl">
        <CardContent>
          <ProjectForm
            initial={blank}
            slugFixed={false}
            pending={create.isPending}
            issues={issuesOf(create.error)}
            submitLabel="Make the project"
            onSubmit={(project) => create.mutate(project)}
          />
        </CardContent>
      </Card>
    </Page>
  );
}
