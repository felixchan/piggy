import type { ConnectionStore } from "@piggy/connections";
import { isConnectorKind } from "@piggy/connectors";
import type { AnyImporter, LedgerRow, Log } from "@piggy/core";
import { type Database, type Import, type ImportJob, imports, type Queue } from "@piggy/db";
import { changedTheLedger, writeImport } from "@piggy/imports";

export interface ImportDeps {
  db: Database;
  store: Pick<ConnectionStore, "openConnection">;
  fetch: typeof fetch;
  getImporter: (source: string) => AnyImporter | undefined;
  log: Log;
  batchSize?: number;
  /** Asked to settle the project's creators once an import changed the ledger. */
  queue: Pick<Queue, "sendSettle">;
}

/** The importer's rows over the import's window, read through its connection, opened. */
async function* rowsOf(
  importer: AnyImporter,
  queued: Import,
  { store, ...ctx }: Pick<ImportDeps, "store" | "fetch" | "log"> & { signal: AbortSignal },
): AsyncIterable<LedgerRow> {
  const { projectId, source } = queued;
  if (!isConnectorKind(source)) throw new Error(`no connector "${source}" in the registry`);
  const { settings, secret } = await store.openConnection(projectId, source);
  const window = { from: queued.windowFrom, until: queued.windowUntil };
  yield* importer.run(window, { settings, secret, ...ctx });
}

/**
 * One queued import: its connection opened, its importer run over the
 * import's window, and every row written through the one path; then, if it
 * changed the ledger, the project's creators are settled. A failure is
 * recorded on the import; the next day's window covers it.
 */
export const executeImport =
  ({ db, store, fetch, getImporter, log, batchSize, queue }: ImportDeps) =>
  async (job: ImportJob): Promise<void> => {
    const queued = await imports.get(db, job.importId);
    if (!queued) return log("no such import", { importId: job.importId });
    const importer = getImporter(queued.source);
    const ctxLog: Log = (message, data) => log(message, { importId: queued.id, ...data });

    const ctx = { store, fetch, signal: job.signal, log: ctxLog };
    // With no importer, `writeImport` fails the import before reading a row.
    const rows = importer ? rowsOf(importer, queued, ctx) : [];
    const ended = await writeImport(db, queued, importer, rows, batchSize);
    if (changedTheLedger(ended)) await queue.sendSettle(ended.projectId);
    log(`import ${ended.status}`, {
      importId: ended.id,
      source: ended.source,
      rowsWritten: ended.rowsWritten,
      error: ended.error,
    });
  };
