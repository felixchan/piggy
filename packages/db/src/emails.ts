import { systemTheme } from "@piggy/core";
import { type EmailKind, type EmailStatus, emailKey, type MailData, render } from "@piggy/mail";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Database, Transaction } from "./client.ts";
import { email, type project } from "./schema/index.ts";

export type Email = typeof email.$inferSelect;

type Db = Database | Transaction;

export interface NewEmail {
  projectId: string;
  key: string;
  kind: EmailKind;
  creatorId: string | null;
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}

/**
 * **An email queued under its key, once ever:** a second with the same key
 * is nothing, and answers undefined, so a retried caller never queues two.
 */
export const queue = async (db: Db, values: NewEmail): Promise<Email | undefined> =>
  (await db.insert(email).values(values).onConflictDoNothing({ target: email.key }).returning())[0];

export const byKey = async (db: Db, key: string): Promise<Email | undefined> =>
  (await db.select().from(email).where(eq(email.key, key)).limit(1))[0];

/** A project's queued email, oldest first. */
export const due = (db: Database, projectId: string): Promise<Email[]> =>
  db
    .select()
    .from(email)
    .where(and(eq(email.projectId, projectId), eq(email.status, "queued")))
    .orderBy(asc(email.createdAt), asc(email.id));

/** Every project with email in one of these statuses. */
export const projectsWith = async (
  db: Database,
  statuses: readonly EmailStatus[],
): Promise<string[]> =>
  (
    await db
      .selectDistinct({ projectId: email.projectId })
      .from(email)
      .where(inArray(email.status, [...statuses]))
  ).map((row) => row.projectId);

/**
 * Moves an email on, only from the statuses named. Undefined when it had
 * moved meanwhile: two workers never send one email.
 */
export const advance = async (
  db: Db,
  id: string,
  from: readonly EmailStatus[],
  set: Partial<Pick<Email, "status" | "messageId" | "error" | "sentAt">>,
): Promise<Email | undefined> =>
  (
    await db
      .update(email)
      .set(set)
      .where(and(eq(email.id, id), inArray(email.status, [...from])))
      .returning()
  )[0];

/** A creator's email, newest first, of some kinds or all. */
export const ofCreator = (
  db: Database,
  creatorId: string,
  kinds?: readonly EmailKind[],
): Promise<Email[]> =>
  db
    .select()
    .from(email)
    .where(
      and(
        eq(email.creatorId, creatorId),
        kinds === undefined ? undefined : inArray(email.kind, [...kinds]),
      ),
    )
    .orderBy(desc(email.createdAt));

/** How many of a kind went to an address since a moment: what the sign-in's own limit counts. */
export const sentSince = async (
  db: Database,
  kind: EmailKind,
  to: string,
  since: Date,
): Promise<number> => {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(email)
    .where(
      and(
        eq(email.kind, kind),
        sql`lower(${email.to}) = lower(${to})`,
        sql`${email.createdAt} >= ${since}`,
      ),
    );
  return row?.n ?? 0;
};

/**
 * **An email written and queued, once by its key:** a kind's template
 * rendered in the project's theme (the browser's own when it has none),
 * plain text first, to a creator, from the app's name. Undefined when its
 * key was queued before.
 */
export const write = <K extends EmailKind>(
  db: Db,
  values: {
    project: Pick<typeof project.$inferSelect, "id" | "theme">;
    kind: K;
    /** What makes it one email ever: a statement's id, a payout's, a link's hash. */
    ref: string;
    creatorId: string | null;
    to: string;
    data: MailData[K];
  },
): Promise<Email | undefined> => {
  const rendered = render(values.kind, values.data, values.project.theme ?? systemTheme);
  return queue(db, {
    projectId: values.project.id,
    key: emailKey(values.kind, values.ref),
    kind: values.kind,
    creatorId: values.creatorId,
    to: values.to,
    ...rendered,
  });
};

/** The latest email of a kind to an address, any case: what a test reads a sign-in link from. */
export const latestTo = async (
  db: Database,
  kind: EmailKind,
  to: string,
): Promise<Email | undefined> =>
  (
    await db
      .select()
      .from(email)
      .where(and(eq(email.kind, kind), sql`lower(${email.to}) = lower(${to})`))
      .orderBy(desc(email.createdAt))
      .limit(1)
  )[0];
