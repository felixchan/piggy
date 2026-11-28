# @piggy/db

Everything that touches Postgres, through one `pg` driver and a
`DATABASE_URL`. Nothing here knows Supabase.

- `src/schema/`: the Drizzle tables: `project`, `run`, `watch`,
  `connection`, `listing`, `listing_version`, `link`, `moment`, `change`, `experiment`, the door's `agent`, `action`, `proposal` and `task`, the ledger's `import`, `fact` and `subscriber_event`, and Better Auth's `user`, `session`, `account`,
  `verification`, and its two-factor plugin's `two_factor` (with
  `user.two_factor_enabled`).
- `migrations/`: SQL written by `pnpm db:generate` (drizzle-kit), applied by
  `pnpm db:migrate` (Drizzle's migrator).
- `projects.ts`, `runs.ts`, `watches.ts`, `connections.ts`: the queries.
  - A `connection` is one account a project is read through, unique on
    (`project_id`, `kind`): its `settings` (jsonb), its `secret`
    (ciphertext) with `secret_version`, its `status` (`unchecked` · `ok` ·
    `failing`), `last_checked_at` and `last_error`. Where its connector
    has a webhook, `webhook_secret` (with `webhook_secret_version`) is the
    secret Piggy made for it, sealed apart: a new key leaves it, and only
    `saveWebhookSecret` replaces it.
  - Every connection query selects the row **without its ciphertexts**,
    plus `hasSecret` and `hasWebhookSecret`. The ciphertext leaves the database by one door,
    `sealedOf`, which only `@piggy/connections` calls. Sealing and opening
    are `@piggy/secrets`'; this package never sees a key.
  - `save` keeps the stored secret when it is given none, and sets the
    status back to `unchecked`.
- `ledger.ts`, `imports.ts`: **the ledger**, each project's record of what
  happened, from every source. Importers write it through
  `@piggy/imports`, and nothing else does.
  - A `fact` is a number a source reports for a day, unique on
    (`project_id`, `source`, `metric`, `day`, `dims_key`). `writeBatch`
    upserts it.
  - **An import replaces each (source, metric, day) it writes.** When it
    succeeds, in the same transaction (`imports.succeed`), `supersede`
    removes every fact of that source, metric and day the import didn't
    write: a row the source has since dropped leaves the ledger. A metric or
    day it wrote nothing for is left alone, and a failed import removes
    nothing.
  - A `subscriber_event` is one thing that happened to one anonymous
    subscriber, unique on (`project_id`, `source`, `event_id`). A duplicate
    is ignored.
  - Every row names the `import` that wrote it: its window, its trigger
    (`manual` · `schedule` · `webhook`), its status, `rows_written` and
    `error`. A batch is one transaction.
- `listings.ts`: a project's store page. A `listing` is one localization,
  unique on (`project_id`, `locale`), with the `countries` it is scored in.
  A `listing_version` is its fields (jsonb, validated by `@piggy/listing`
  on the way in), a `note`, a `number` within the listing and a `state`
  (`draft` · `submitted` · `live` · `retired`). Nothing changes a saved
  version's fields: `addVersion` writes them once, and `setState` moves the
  state alone. Marking one live retires the live one in the same
  transaction, and a partial unique index keeps at most one live. A
  version that goes live is recorded as a `listing` change in that same
  transaction (core's `changeSources.listing`); one already live records
  none.
- `changes.ts`: what was done to a project that could move its numbers. A
  `change` has a `day`, a `kind` (core's `changeKinds`), a `title`, a
  `note`, and a `ref` when Piggy recorded it itself (a listing version's
  id). An `experiment` is a question asked of one change: a `rate` (one of
  the funnel's four), `days` a side, `settle` days left out, and an
  optional `filter` (one dimension's value). Its answer is computed, never
  stored. It points at its change within its own project
  (`experiment_change_fk`, on both columns), and the database refuses to
  remove a change while an experiment points at it: `remove` answers
  `{ refused: "experiments" }`.
- `links.ts`: a project's links to the App Store. A `link` has a
  `channel` (`@piggy/links`' `linkChannels`), a `name`, a `note` and its
  `campaign` token, unique on (`project_id`, `campaign`) and checked
  against the token's rule (`a–z`, `0–9`, single hyphens, at most 30) by
  the database itself. A link is archived (`archived_at`), never deleted,
  and nothing changes its token: `create` takes the token from a function
  of every token the project has given, archived ones too, with the
  project's row locked while it chooses, and `update` sets the name and
  note alone.
- `agents.ts`, `actions.ts`, `proposals.ts`, `tasks.ts`: **the door**, how
  agents work Piggy (the api's `/mcp`).
  - An `agent` keeps its key only as `key_hash` (sha256, hex) and
    `key_prefix`; `byKeyHash` finds a live one, never a revoked one, and
    `replaceKey` makes the old key stop at once. `reach` is the ids of the
    projects it may see, or every project when its list is empty.
  - The `action` log: every write through the door, and every owner
    decision, with its input (redacted by the caller), outcome, reason and
    `ref`. A write that succeeded keeps the agent's `idempotency_key`
    (unique per agent) and its `result`, so a retry is answered from the
    log. A read is counted, one row per agent, door tool and `day`
    (`countRead`). `countSince` is what a cap counts: an agent's successful
    calls of some door tools since a moment.
  - A `proposal` is a payload of a registered kind (the api's registry), its
    `summary`, and its `status`. `approve` locks it and runs the kind's
    `apply` in the transaction that marks it approved, with what it made as
    `ref`; if `apply` throws, nothing is written and the caller marks it
    `failed` (`fail`). A waiting proposal past `expires_at` is marked
    expired by each list and decision first (`expire`); no job runs it.
  - A `task` is work left for the agents. `next` claims the oldest one an
    agent may take in one statement (`for update skip locked`), so two
    claims at once never get the same task. A claim older than a day
    (`@piggy/door`'s `TASK_CLAIM_HOURS`) lapses: `next` takes it again, and each
    list reopens it. `done` and `release` need the agent's own claim.
- `runs.ts`' `reach`: runs filed in one of a reader's projects or in none.
- `queue.ts`: pg-boss, in its own `pgboss` schema. The `run` queue (two
  retries with backoff) and the `watch-fire` queue, which holds one schedule
  per enabled watch, keyed by the watch's id. The `import` queue (no
  retries: the next day's window covers a failed one) and the `import-fire`
  queue, which holds one daily schedule per connection that imports, keyed
  `<projectId>/<source>`. The api opens it as a producer; only the worker
  fires schedules. A worker carries `RUNS_AT_ONCE` runs at once, so a run
  needing no host never waits behind runs held to a host's pace.
  `outreach.send` (every minute) and `outreach.read` (every five minutes,
  or one project's when woken) are the outbox's, both `stately`. `wake` asks
  for one project's work of a kind; a connection turning ok uses it.
- `outreach.ts`: **the outbox** (migration 0015). A `thread` is a
  conversation with one creator at one address through the project's
  mailbox; a `message` is Piggy's (`out`: queued, then sent or failed,
  kept as it went) or theirs (`in`, received once by its Gmail id). A
  `suppression` keeps only the sha256 of the address, lower-cased and
  trimmed, and is never deleted. `suppress` is the one rule path: the row,
  the address's threads closed and its waiting messages failed, each
  creator moved by the reason's stage, and a complaint's mailbox paused, in
  one transaction. `mailbox` keeps a gmail connection's history id and its
  pause.
- `enqueue.ts`: the one way a run begins, by hand or by a watch, and the
  one way a queued import begins.
- `testing.ts`: `piggy_test_<suite>` databases for the database tests and
  the smoke; `testDatabaseOf` refuses any other name.

`pnpm test` here has no unit tests; `pnpm test:db` needs the stack up.
