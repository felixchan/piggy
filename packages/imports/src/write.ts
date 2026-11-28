import {
  type CheckedRow,
  currencyOf,
  currencyRefusal,
  type Importer,
  type LedgerRow,
  rowCheck,
} from "@piggy/core";
import { type Database, type Import, imports, ledger, projects } from "@piggy/db";
import { describeError } from "@piggy/secrets";

/** How many rows one transaction writes. */
export const BATCH_SIZE = 500;

/** What the ledger needs of an importer to check its rows: its source and what it declared. */
export type Declared = Pick<Importer, "source" | "title" | "metrics" | "events" | "currencies">;

/**
 * **The one way rows reach the ledger.** It moves an import to running,
 * checks every row against the registry and what the importer declared,
 * and writes them in batches, one transaction each. Once the last batch is
 * written the import succeeds, and **each (source, metric, day) it wrote
 * holds only what it wrote** (`ledger.supersede`). Any error (a refused
 * row, the source failing) fails the import with the error, redacted: the
 * batch it fell in is not written, the batches before it stay, and nothing
 * is removed. It never throws; it returns the import as it ended.
 */
export const writeImport = async (
  db: Database,
  queued: Pick<Import, "id" | "projectId" | "source">,
  importer: Declared | undefined,
  rows: AsyncIterable<LedgerRow> | Iterable<LedgerRow>,
  batchSize = BATCH_SIZE,
): Promise<Import> => {
  await imports.start(db, queued.id);
  const from = { projectId: queued.projectId, source: queued.source, importId: queued.id };
  let written = 0;
  try {
    if (!importer) throw new Error(`no importer for "${queued.source}" in the registry`);
    const project = await projects.byId(db, queued.projectId);
    const refused = project && currencyRefusal(importer, currencyOf(project.context));
    if (refused) throw new Error(refused);
    const check = rowCheck(importer);
    let batch: CheckedRow[] = [];
    for await (const row of rows) {
      batch.push(check(row));
      if (batch.length < batchSize) continue;
      written += await ledger.writeBatch(db, from, batch);
      batch = [];
    }
    if (batch.length > 0) written += await ledger.writeBatch(db, from, batch);
    return await imports.succeed(db, queued.id, written);
  } catch (error) {
    return await imports.fail(db, queued.id, describeError(error), written);
  }
};
