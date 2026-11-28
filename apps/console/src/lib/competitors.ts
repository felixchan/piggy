import { addCompetitors, type Competitor } from "@piggy/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, read } from "./api.ts";
import { useChosenProject } from "./chosen-project.ts";

/**
 * The chosen project's competitors, and adding one through the projects api.
 * Tools know nothing of projects: this is how a view module offers it.
 * Null while no project is chosen.
 */
export const useCompetitors = () => {
  const { project } = useChosenProject();
  const queryClient = useQueryClient();
  const add = useMutation({
    mutationFn: async (competitor: Competitor) => {
      if (!project) throw new Error("no project is chosen");
      const context = addCompetitors(project.context, [competitor]);
      return read(
        api.projects[":slug"].$patch({ param: { slug: project.slug }, json: { context } }),
      );
    },
    // A project's competitors feed the tools' prefill, so both are read again.
    onSuccess: () =>
      Promise.all(
        ["projects", "tools"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      ),
  });
  if (!project) return null;
  const ids = new Set(project.context.competitors.map((c) => c.appStoreId));
  return {
    project,
    competitors: project.context.competitors,
    has: (appStoreId: string) => ids.has(appStoreId),
    add: (competitor: Competitor) => add.mutate(competitor),
    adding: add.isPending ? add.variables?.appStoreId : undefined,
  };
};
