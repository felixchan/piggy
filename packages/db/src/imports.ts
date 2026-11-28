import type { ImportTrigger, ImportWindow } from "@piggy/core";
import { and, desc, eq } from "drizzle-orm";
import { type Database, one } from "./client.ts";
import { supersede } from "./ledger.ts";
import { ledgerImport } from "./schema/index.ts";

export type Import = typeof ledgerImport.$inferSelect;

export interface ImportRequest {
  projectId: string;
  source: string;
  window: ImportWindow;
  trigger: ImportTrigger;
}

const windowColumns = (window: ImportWindow) => ({
  windowFrom: window.from,
  windowUntil: window.until,
});

/** An import, queued for the worker. */
export const create = async (db: Database, request: ImportRequest): Promise<Import> =>
  one(
    await db
      .insert(ledgerImport)
      .values({
        projectId: request.projectId,
        source: request.source,
        trigger: request.trigger,
        ...windowColumns(request.window),
      })
      .returning(),
  );

export const get = async (db: Database, id: string): Promise<Import | undefined> =>
  (await db.select().from(ledgerImport).where(eq(ledgerImport.id, id)).limit(1))[0];

/** The window of a source's latest import that succeeded, for its importer's next one. */
export const lastSucceeded = async (
  db: Database,
  projectId: string,
  source: string,
): Promise<ImportWindow | undefined> => {
  const row = (
    await db
      .select({ from: ledgerImport.windowFrom, until: ledgerImport.windowUntil })
      .from(ledgerImport)
      .where(
        and(
          eq(ledgerImport.projectId, projectId),
          eq(ledgerImport.source, source),
          eq(ledgerImport.status, "succeeded"),
        ),
      )
      .orderBy(desc(ledgerImport.queuedAt))
      .limit(1)
  )[0];
  return row;
};

/** Each source's latest import for a project. */
export const latestBySource = (db: Database, projectId: string): Promise<Import[]> =>
  db
    .selectDistinctOn([ledgerImport.source])
    .from(ledgerImport)
    .where(eq(ledgerImport.projectId, projectId))
    .orderBy(ledgerImport.source, desc(ledgerImport.queuedAt), desc(ledgerImport.id));

/** Each source's latest import that succeeded, for a project: what the ledger has from it. */
export const latestSucceededBySource = (db: Database, projectId: string): Promise<Import[]> =>
  db
    .selectDistinctOn([ledgerImport.source])
    .from(ledgerImport)
    .where(and(eq(ledgerImport.projectId, projectId), eq(ledgerImport.status, "succeeded")))
    .orderBy(ledgerImport.source, desc(ledgerImport.finishedAt), desc(ledgerImport.id));

// The life of an import, as the worker or a webhook moves it.

export const start = async (db: Database, id: string): Promise<Import | undefined> =>
  (
    await db
      .update(ledgerImport)
      .set({ status: "running", startedAt: new Date() })
      .where(eq(ledgerImport.id, id))
      .returning()
  )[0];

/**
 * It succeeded, in one transaction with what that means for the ledger:
 * each (source, metric, day) it wrote now holds only what it wrote
 * (`ledger.supersede`).
 */
export const succeed = (db: Database, id: string, rowsWritten: number): Promise<Import> =>
  db.transaction(async (tx) => {
    const done = one(
      await tx
        .update(ledgerImport)
        .set({ status: "succeeded", rowsWritten, error: null, finishedAt: new Date() })
        .where(eq(ledgerImport.id, id))
        .returning(),
    );
    await supersede(tx, { projectId: done.projectId, source: done.source, importId: id });
    return done;
  });

/**
 * It failed: what was written before the failing batch stays, and is
 * counted. A failed import removes nothing.
 */
export const fail = async (
  db: Database,
  id: string,
  error: string,
  rowsWritten: number,
): Promise<Import> =>
  one(
    await db
      .update(ledgerImport)
      .set({ status: "failed", rowsWritten, error, finishedAt: new Date() })
      .where(eq(ledgerImport.id, id))
      .returning(),
  );
