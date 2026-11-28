# @piggy/imports

The machinery of importing: **the one way rows reach the ledger**, and what
each source of a project can do. The api and the worker each use it; it
never opens a secret (the worker's import does, through
`@piggy/connections`).

- `writeImport(db, import, importer, rows, batchSize?)`: moves the import to
  running, checks every row with core's `rowCheck` (the registry, and what
  the importer declared), and writes them in batches of 500, one
  transaction each (`@piggy/db`'s `ledger.writeBatch`: facts upserted,
  duplicate events ignored). Any error fails the import with the error,
  redacted: the batch it fell in is not written, the batches before it stay,
  and `rows_written` counts them. It never throws.
- `importService({ db, queue, importers })`:
  - `ledgerSources(projectId)`: each importer's source as the arithmetic
    reads it, what it may write, which events its daily import sees
    (`dailyEvents`, all of them unless it says), and whether it has ever
    imported into the project.
  - `list(projectId)`: every connector's source, whether Piggy has an
    importer for it, whether **Run now** works (`runnable`: `true` or the
    sentence why not), whether it imports each day (`scheduled`), and its
    latest import.
  - `start(projectId, source, "manual" | "schedule")`: queues an import of
    the importer's `window(now, lastSucceeded)`, or answers with the
    sentence. Run now needs a runnable source; a schedule's firing needs a
    scheduled one.
  - `receive(projectId, source, rows, window?)`: rows a source sent by
    itself, recorded as an import with the `webhook` trigger and written
    through `writeImport`.
  - `deliver(projectId, source, body)`: one webhook delivery's body, read
    by the source's importer (`receive(body)`) into rows and handed to
    `receive`, with what it carried that the ledger doesn't keep
    (`skipped`). The importer's `DeliveryRefused` comes out before any
    import is made. `takesDeliveries(source)` says whether it would read
    one. The api's webhook receiver calls these.
  - `sync(projectId, source)` and `syncAll()`: keep each connection's one
    daily schedule (06:30 in the owner's zone, `PIGGY_TIMEZONE`) in step.

**What a source needs, in order** (`gates` in `service.ts`; the first one
not met is the sentence):
1. an importer in the list: "Piggy can't import App Store Connect yet.";
2. a connection with its secret saved: "Connect RevenueCat first.";
3. settings its connector still accepts;
4. the importer's own `ready(settings)`: "Tidewise has no App Store id yet".

That makes it **runnable**. It is **scheduled** when it is runnable and its
connection's check passed (`ok`). The api syncs the schedule as a
connection is saved, checked or removed, and the worker syncs every
connection when it starts, so an importer added to the list schedules the
connections already checked.
