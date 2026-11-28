# Contributing to Piggy

Thank you for helping. `AGENTS.md` holds the rules every change keeps;
this file is how to set up, how to check your work, and how to add the
three things Piggy is built to grow by: a tool, a connector and an
importer.

## Setup

Follow the quickstart in `README.md`: Node 22, pnpm 12, Docker, then
`pnpm install`, `.env.local` from `.env.example`, `docker compose up -d`,
`pnpm db:migrate` and `pnpm db:seed`. `pnpm dev` runs the console, the api,
the worker and the portal with reloading, on 4310, 4311 and 4312.

The database tests and the smoke make databases of their own, named
`piggy_test_<suite>`, on the server `PIGGY_TEST_DATABASE_URL` names. They
never touch `DATABASE_URL`.

## The gate

| Command | What it runs | Needs |
| --- | --- | --- |
| `pnpm check` | the typecheck, the lint (Biome) and the unit tests | nothing running |
| `pnpm test:db` | the database tests | Postgres |
| `pnpm check:full` | all of the above, then the end-to-end smoke | Postgres, the installed Chrome, and a test owner |

The smoke signs in as a test owner it makes in its own database: set
`PIGGY_TEST_OWNER_EMAIL` and `PIGGY_TEST_OWNER_PASSWORD` (twelve or more
characters) in `.env.local` first, never your own sign-in.

Run `pnpm check` before every pull request, and `pnpm check:full` when you
change the database, the api or a page. CI runs `pnpm check` and
`pnpm test:db` on every pull request. `pnpm format` fixes formatting and
import order.

## Commits and pull requests

- One logical change per commit, with a subject that says what changed.
  Stage the exact paths you changed rather than everything.
- A schema change is one migration of its own, made with `pnpm db:generate`
  from the Drizzle schema in `packages/db/src/schema/`.
- In the pull request, say what changed and why, and paste the real output
  of `pnpm check`.
- Never commit a secret or a recording that holds one.

## Adding a tool

A tool is one capability with a typed input and a typed result. The model
to copy is `packages/tools/appstore-search/`: read the whole package first.
Its contract is `defineTool` in `packages/core/src/tool.ts`.

1. **Its package,** `packages/tools/<id>/`, named `@piggy/tool-<id>`. It
   holds the input and output schemas; a zod parser of the outside reply
   (only the fields used, and a typed error on a malformed body); `run`;
   its pure analysis functions; its `prefill`, which reads only the project
   fields it needs; its watch-inputs helper; its `recordings`, the
   fixtures they read; and its unit tests.
2. **One line in `packages/registry/src/index.ts`**, the one list of tools.
   The api, the worker and the schedules read nothing else.
3. **Its view module,** `apps/console/src/tools/<id>/` (`InputForm`,
   `WatchInputsForm`, `ResultView`, `RunSummary`), and one line in the
   console's view table, `apps/console/src/tools/index.ts`. The table's
   test, `apps/console/src/tools/index.test.ts`, fails for any tool in the
   registry without a view.
4. **One row in `packages/fetch/src/rates.ts`** if it reaches a host the
   table doesn't name, at a rate the host allows.

A tool reads the network only through `ctx.fetch`, never sets a
`User-Agent`, and never stores a person's name. If it needs the machinery
to do more, improve the abstraction in `packages/core`, the api or the
worker, never a special case for one tool. Pure logic two tools share goes
in a package of its own under `packages/`.

## Adding a connector

A connector is an account Piggy reads or writes for a project, such as
RevenueCat or Amazon SES. Its contract is `defineConnector` in
`packages/core/src/connector.ts`; a small model is
`packages/connectors/ses/`.

1. **Its package,** `packages/connectors/<kind>/`, named
   `@piggy/connector-<kind>`: its settings and secret schemas, its check,
   its client, its recordings and its tests. The console's form is drawn
   from the schemas: each field declares its title, description and
   placeholder with zod's `.meta()`, and there is no view to write.
2. **One line in `packages/connectors/registry/src/index.ts`**, the one list
   of connectors. The table, the api, the worker and the console read
   nothing else. A secret is sealed and opened only in
   `@piggy/connections`.
3. **One row in `packages/fetch/src/rates.ts`** for its host.

## Adding an importer

An importer brings one connector's source into the ledger. Its contract
is in `packages/core/src/importer.ts`; a model is
`packages/importers/search-console/`.

1. **Its package,** `packages/importers/<source>/`, named
   `@piggy/importer-<source>`, where the source is its connector's kind: the
   metrics and subscriber events it may write, its window, its `run`, which
   reads the source through `ctx.fetch` and yields ledger rows, its
   `receive` if the source sends webhooks, its recordings and its tests.
   Every metric it writes is a row of core's metric table,
   `packages/core/src/metric.ts`, and every row it yields is checked
   against what it declared.
2. **One line in `packages/importers/registry/src/index.ts`**, the one list
   of importers. The worker imports every ready connection of that kind
   each day; the api and the console read nothing else.

## Reporting a problem

Open an issue with the bug or feature template. A vulnerability goes
privately, as `SECURITY.md` says, never in an issue.
