import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import type { Project } from "./api.ts";
import { queries } from "./queries.ts";

/** The project in the URL (`?project=<slug>`), if one is chosen and exists. */
export const useChosenProject = (): { slug: string | undefined; project: Project | undefined } => {
  const { project: slug } = useSearch({ from: "__root__" });
  const { data: projects } = useQuery(queries.projects());
  return { slug, project: projects?.find((p) => p.slug === slug) };
};
