import { NO_PROJECT } from "@piggy/core";
import { type Database, projects } from "@piggy/db";

/**
 * A run filter's project: `none` is "filed into no project", a slug is that
 * project, and an unknown slug is not found.
 */
export const projectFilter = async (
  db: Database,
  slug: string | undefined,
): Promise<{ found: true; projectId?: string | null } | { found: false }> => {
  if (slug === undefined) return { found: true };
  if (slug === NO_PROJECT) return { found: true, projectId: null };
  const project = await projects.bySlug(db, slug);
  return project ? { found: true, projectId: project.id } : { found: false };
};

export const projectExists = async (db: Database, id: string | null | undefined) =>
  id == null || (await projects.byId(db, id)) !== undefined;
