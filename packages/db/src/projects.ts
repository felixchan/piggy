import type { NewProject, ProjectPatch, Theme } from "@piggy/core";
import { asc, eq } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import { project } from "./schema/index.ts";

export type Project = typeof project.$inferSelect;

export const list = (db: Database): Promise<Project[]> =>
  db.select().from(project).orderBy(asc(project.name));

export const bySlug = async (db: Database, slug: string): Promise<Project | undefined> =>
  (await db.select().from(project).where(eq(project.slug, slug)).limit(1))[0];

export const byId = async (db: Database | Transaction, id: string): Promise<Project | undefined> =>
  (await db.select().from(project).where(eq(project.id, id)).limit(1))[0];

export const create = async (db: Database, values: NewProject): Promise<Project> =>
  one(await db.insert(project).values(values).returning());

/** Makes the project unless one with its slug exists; never overwrites. */
export const ensure = async (db: Database, values: NewProject): Promise<Project> => {
  await db.insert(project).values(values).onConflictDoNothing({ target: project.slug });
  return one(await db.select().from(project).where(eq(project.slug, values.slug)));
};

export const update = async (
  db: Database,
  slug: string,
  patch: ProjectPatch,
): Promise<Project | undefined> =>
  (await db.update(project).set(patch).where(eq(project.slug, slug)).returning())[0];

/** Sets a project's theme: the portal's look, read from the app's own site. */
export const setTheme = async (db: Database, slug: string, theme: Theme): Promise<void> => {
  await db.update(project).set({ theme }).where(eq(project.slug, slug));
};
