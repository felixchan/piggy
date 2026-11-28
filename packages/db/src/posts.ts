import type { RecordedChange } from "@piggy/core";
import type { HoldReason, NewPost, NewPostCheck } from "@piggy/creators";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import * as changes from "./changes.ts";
import { type Database, one } from "./client.ts";
import { creator, deal, hold, post, postCheck } from "./schema/index.ts";

export type Post = typeof post.$inferSelect;
export type PostCheck = typeof postCheck.$inferSelect;
export type Hold = typeof hold.$inferSelect;

/**
 * Records a post and, in the same transaction, the Change it is (kind
 * `post`, its `ref` the post), so the post's lift is read like any other.
 */
export const record = (
  db: Database,
  projectId: string,
  values: NewPost & { foundBy: string | null },
  changeOf: (made: Post) => RecordedChange,
): Promise<{ post: Post; change: changes.Change }> =>
  db.transaction(async (tx) => {
    const made = one(await tx.insert(post).values(values).returning());
    const change = await changes.record(tx, projectId, changeOf(made));
    return { post: made, change };
  });

/** A post of one of the project's creators. */
export const get = async (db: Database, projectId: string, id: string) =>
  (
    await db
      .select({ post, creator })
      .from(post)
      .innerJoin(creator, eq(creator.id, post.creatorId))
      .where(and(eq(post.id, id), eq(creator.projectId, projectId)))
      .limit(1)
  )[0];

/** Each creator's posts, newest first. */
export const ofCreators = (db: Database, creatorIds: readonly string[]): Promise<Post[]> =>
  creatorIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(post)
        .where(inArray(post.creatorId, [...creatorIds]))
        .orderBy(desc(post.postedOn), desc(post.createdAt));

export const checks = (db: Database, postIds: readonly string[]): Promise<PostCheck[]> =>
  postIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(postCheck)
        .where(inArray(postCheck.postId, [...postIds]))
        .orderBy(desc(postCheck.checkedAt));

/**
 * Records a check of a post, and in the same transaction what it means for
 * the creator: a check without the disclosure opens a hold on the post (one,
 * however many checks fail), and a check with it closes the post's open hold.
 */
export const check = (
  db: Database,
  creatorId: string,
  values: NewPostCheck & { checkedBy: string | null },
): Promise<{ check: PostCheck; hold: Hold | null }> =>
  db.transaction(async (tx) => {
    const made = one(await tx.insert(postCheck).values(values).returning());
    const reason: HoldReason = "post_undisclosed";
    const open = and(
      eq(hold.creatorId, creatorId),
      eq(hold.reason, reason),
      eq(hold.ref, values.postId),
      isNull(hold.closedAt),
    );
    if (values.disclosed) {
      await tx.update(hold).set({ closedAt: sql`now()` }).where(open);
      return { check: made, hold: null };
    }
    await tx.insert(hold).values({ creatorId, reason, ref: values.postId }).onConflictDoNothing();
    return { check: made, hold: one(await tx.select().from(hold).where(open)) };
  });

/** Each creator's holds, newest first: open or, with `open: false`, every one. */
export const holds = (
  db: Database,
  creatorIds: readonly string[],
  { open = true }: { open?: boolean } = {},
): Promise<Hold[]> =>
  creatorIds.length === 0
    ? Promise.resolve([])
    : db
        .select()
        .from(hold)
        .where(
          and(inArray(hold.creatorId, [...creatorIds]), open ? isNull(hold.closedAt) : undefined),
        )
        .orderBy(desc(hold.openedAt));

/**
 * The posts a rule watches, of the projects whose program is on: each with
 * its project, its creator's name, and when the creator's latest deal ended
 * (null while it runs, or with no deal).
 */
export const watched = async (db: Database, projectIds: readonly string[]) => {
  if (projectIds.length === 0) return [];
  const latestEnded = sql<Date | null>`(
    select ${deal.endedAt} from ${deal}
    where ${deal.creatorId} = ${creator.id}
    order by ${deal.approvedAt} desc limit 1
  )`.mapWith((value: string | null) => (value === null ? null : new Date(value)));
  return db
    .select({
      id: post.id,
      url: post.url,
      postedOn: post.postedOn,
      projectId: creator.projectId,
      creatorName: creator.name,
      dealEndedAt: latestEnded,
    })
    .from(post)
    .innerJoin(creator, eq(creator.id, post.creatorId))
    .where(inArray(creator.projectId, [...projectIds]));
};
