# Working on Piggy

These rules bind every change, whoever makes it: a person or a coding
agent. `CLAUDE.md` is a link to this file, so every agent reads the same
rules. `README.md` says what Piggy is; `CONTRIBUTING.md` says how to set
it up and how to add a tool, a connector or an importer.

## The gate

- **`pnpm check`** runs the typecheck, the lint and the unit tests across
  the workspace. Run it before you open a pull request, and paste its real
  output; a green claim without the output isn't one.
- **`pnpm check:full`** adds the database tests and the end-to-end smoke.
  It needs Postgres (`docker compose up -d`), the installed Chrome, and a
  test owner in `.env.local` (`PIGGY_TEST_OWNER_EMAIL` and
  `PIGGY_TEST_OWNER_PASSWORD`).
- `pnpm format` fixes what the lint can fix.

## The rules of the code

- **Decide where a responsibility belongs before you write it.** Compose
  through the abstractions that exist, and improve one rather than patch
  around it. A rule belongs in a type, a table or a registry, never in a
  stack of conditionals.
- **Plain Postgres.** All data goes through Drizzle over a Postgres URL,
  `DATABASE_URL`. No Supabase client, Supabase Auth or `pg_cron` in the
  code: the database is any Postgres, local or hosted.
- **A tool never needs a project.** A project is optional context that
  pre-fills a tool's input. A tool's `prefill` reads only the project
  fields it uses.
- **The look is `packages/ui`'s tokens.** Every screen is built from its
  components and its CSS variables. There is no one-off CSS and no raw
  colour outside its token file.
- **No AI in the daily path.** Tools, collectors and importers are plain
  code.
- **Read other people's services gently.** Everything reaches the network
  through `@piggy/fetch`, which holds each host's rate. Apple's search api
  allows roughly twenty calls a minute. Never flood an endpoint, and never
  pose as a browser.
- **Tests never call a live service.** Each tool, connector and importer
  carries recordings, and the tests run on them.
- **Never commit a secret.** Keys live in `.env.local`, which is
  gitignored, or sealed in the database. Never print one in a log, an
  issue or a pull request.

## Working habits

- Keep commits small and logical, one change each. Stage exact paths
  rather than everything.
- A schema change is one migration, made with `pnpm db:generate`.
- Stop a process you started by its PID, never by a pattern.
- If something is wrong or unclear, stop and say so rather than guess.
