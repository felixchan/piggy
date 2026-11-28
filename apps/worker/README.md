# @piggy/worker

Runs the jobs and fires the schedules (pg-boss). Schedules fire only while
it runs. It needs `PIGGY_SECRET_KEY`, to open the connections importers
read.

- `src/execute.ts`: one attempt at one run. It calls the tool, checks the
  output with the tool's own schema, and stores it; a throw is recorded and
  retried, and only the last attempt marks the run failed.
- Runs go `@piggy/db`'s `RUNS_AT_ONCE` at a time. The gentle fetch's
  buckets are the process's, so each host's pace is the same at any number;
  `src/at-once.db.test.ts` shows a pack finishing while searches still wait
  on Apple's pace.
- `src/fire.ts`: a watch fires, so one run per input is made, under the
  watch's project.
- Its log is `@piggy/secrets`' `jsonLog`, and a run's stored error is
  `describeError`'s: both redacted, so no secret reaches either.
- `src/import.ts`: one queued import. It opens the connection
  (`connectionStore({ db, keyring }).openConnection`), runs the importer
  over the import's window, and writes every row through
  `@piggy/imports`' `writeImport`. A failure is recorded on the import and
  not retried: the next day's window covers it.
- `src/worker.ts` also fires each connection's daily import (06:30 in the
  owner's zone, `PIGGY_TIMEZONE`) through `importService.start(…, "schedule")`, and when it
  starts it syncs every connection's schedule, so an importer added to the
  list schedules the connections already checked.
- The importers are `@piggy/importers`' list; tests pass their own
  (`importers`), with a small `batchSize`.
- The fetch every tool and importer is given is `@piggy/fetch`'s:
  `PIGGY_FETCH` picks `live` (the gentle fetch) or `fixtures` (the tools'
  and the importers' recordings).
- **The outbox** (`src/outreach/`):
  - `send.ts`, `outreach.send` every minute: each due message goes through
    its project's mailbox, one a mailbox a minute. Outside the recipient's
    window now, it moves to the next; the standing send rules run again (a
    suppression or a closed stage fails it, a mailbox not ok or paused keeps
    it waiting). Gmail's refusal fails it with Google's words, and nothing
    retries it. A pitch sent moves its creator to Contacted.
  - `read.ts`, `outreach.read` every five minutes and when a mailbox turns
    ok: history since the kept history id, or the last day on the first
    read or after Google's 404. Each new message is settled by
    `@piggy/db`'s `outreach.settleIncoming` (beside `suppress`, so the
    api's MCP test takes the same path): stored on its thread, then the
    reply rules (STOP, the mailto unsubscribe, a bounce, a complaint, which
    pauses the mailbox); any other reply moves its creator to Replied and
    becomes an `answer` task.
  - `mailboxFor` opens the project's gmail connection; tests bring a fake
    Gmail (`fake-gmail.ts`), shaped from Google's documentation.
- `src/creators/rules.ts` gains `follow_up`: a thread with no reply,
  nothing queued, past the program's `followUpDays`, under `maxFollowUps`,
  gets one `follow_up` task per follow-up.
