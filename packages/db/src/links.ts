import type { LinkChannel } from "@piggy/links";
import { and, asc, eq, isNull } from "drizzle-orm";
import { type Database, one } from "./client.ts";
import { link, project } from "./schema/index.ts";

export type Link = typeof link.$inferSelect;

const live = (projectId: string, id?: string) =>
  and(
    eq(link.projectId, projectId),
    isNull(link.archivedAt),
    id === undefined ? undefined : eq(link.id, id),
  );

/** A project's live links, oldest first. */
export const list = (db: Database, projectId: string): Promise<Link[]> =>
  db.select().from(link).where(live(projectId)).orderBy(asc(link.createdAt), asc(link.id));

/** One of a project's live links. */
export const get = async (db: Database, projectId: string, id: string): Promise<Link | undefined> =>
  (await db.select().from(link).where(live(projectId, id)).limit(1))[0];

/**
 * Makes a link, its token chosen by `tokenOf` from every token the project
 * has ever given, archived links' too. The project's row is locked while it
 * chooses, so two links made at once never choose the same.
 */
export const create = (
  db: Database,
  values: { projectId: string; channel: LinkChannel; name: string; note: string },
  tokenOf: (taken: ReadonlySet<string>) => string,
): Promise<Link> =>
  db.transaction(async (tx) => {
    await tx
      .select({ id: project.id })
      .from(project)
      .where(eq(project.id, values.projectId))
      .for("update");
    const taken = await tx
      .select({ campaign: link.campaign })
      .from(link)
      .where(eq(link.projectId, values.projectId));
    const campaign = tokenOf(new Set(taken.map((row) => row.campaign)));
    return one(
      await tx
        .insert(link)
        .values({ ...values, campaign })
        .returning(),
    );
  });

/** A live link's new name or note. Nothing here changes its token or its channel. */
export const update = async (
  db: Database,
  projectId: string,
  id: string,
  patch: { name?: string; note?: string },
): Promise<Link | undefined> =>
  (await db.update(link).set(patch).where(live(projectId, id)).returning())[0];

/** Archives a live link: it leaves the list, and its token stays given. */
export const archive = async (
  db: Database,
  projectId: string,
  id: string,
): Promise<Link | undefined> =>
  (await db.update(link).set({ archivedAt: new Date() }).where(live(projectId, id)).returning())[0];
