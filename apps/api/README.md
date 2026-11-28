# @piggy/api

The HTTP api: Hono on `@hono/node-server`. Every route but `/api/auth/*`,
the webhooks (`/api/hooks/*`) and `/api/health` needs a session. Beside `/api`, the
door (`/mcp`) is where agents work Piggy with keys of their own.

- `src/app.ts`: the routes, built from injected services; `AppType` is
  exported for `hono/client`.
- `src/routes/`: tools (with a chosen project's prefill), projects, runs,
  watches, connections. A run's or a watch's input is checked by the
  tool's own schema, so a 400 names the field (`input.country`,
  `inputs.2.term`).
- `src/routes/connections.ts`: a project's connections.
  - `GET /api/projects/:slug/connections`: every connector kind, with its
    form, help, settings, status and `hasSecret`. **Never the secret.**
  - `PUT /api/projects/:slug/connections/:kind`, `{ settings, secret? }`,
    each checked by the connector's own schema (a 400 names
    `settings.projectId`, `secret.apiKey`). Leaving out the secret keeps
    the stored one.
  - `POST …/:kind/check`: the check runs here, through the gentle fetch
    (`@piggy/fetch`), within 20 seconds. 409 when no secret is saved.
  - `DELETE …/:kind`.
  - `POST …/:kind/webhook`: for a connector with a webhook (RevenueCat),
    makes the `Authorization` header its service is set to send, and
    answers `{ connection, authorization }`: **the one response that
    carries a secret, once.** 409 until the key is saved; 404 for a
    connector without one. The list shows each webhook's `made`, its
    `path` and its `url` (null while `PIGGY_PUBLIC_URL` is unset).
  - Each save, check and removal keeps the connection's daily import
    schedule in step (`@piggy/imports`' `sync`).
  - `GET /api/connections/failing`: every project's failing connections,
    for home's "needs you".
- `src/routes/imports.ts`: a project's imports.
  - `GET /api/projects/:slug/imports`: every connector's source, whether
    Piggy has an importer for it, `runnable` and `scheduled` (`true`, or
    the sentence why not), its schedule, and its latest import.
  - `POST /api/projects/:slug/imports/:source`: **Run now.** 202 with the
    queued import, or 409 `{ error: "not ready", reason }` with the
    sentence (the importer's own `ready`, or what it is missing).
- `src/routes/health.ts`: `GET /api/health`, outside the sign-in:
  `{ ok: true, migrations }`, the count of migrations the database has run
  (`@piggy/db`'s `migrationsRun`), which the deploy compares with its
  bundle's; `503 { ok: false, migrations: null }` when the database can't
  be read.
- `src/routes/hooks.ts`: **the webhooks**, `POST /api/hooks/:source/:slug`
  (RevenueCat's is `/api/hooks/revenuecat/<slug>`), outside the sign-in.
  - Authorized by the connection (`authorizeDelivery`): the header Piggy
    made, and the signature when a signing secret is saved. Otherwise 401,
    and nothing is written.
  - The body is read by the source's importer (`receive`) and written
    through `importService.deliver`, the one path, as an import with the
    `webhook` trigger. 200 once stored; a redelivery writes nothing and
    still answers 200; 400 for a body it can't read; 500 if the rows
    weren't stored, so the service retries.
  - Each delivery's log line names the import, its rows and what it
    skipped (`TEST`), never anything about the person.
  - It needs a public address: until `PIGGY_PUBLIC_URL` is set, no
    service can reach it.
- `src/routes/ledger.ts`: a project's ledger, computed here by
  `@piggy/metrics` and never stored.
  - `GET /api/projects/:slug/ledger/series?metric&from&until&grain&by&top`:
    one metric by day, week or month, added up by its own rule, one line
    per value of `by`; with `top`, the largest lines and one "other" line
    made from the rest's facts by the same rule.
  - `GET /api/projects/:slug/ledger/summary?from&until&grain&cohort&sandbox`:
    the funnel over the window, subscriptions and the LTV estimate as of
    the window's end, and the cohorts (`grain` day, week or month,
    `cohort` `trial_started` or `first_paid`). Production events only, unless
    `sandbox=true`. It is `@piggy/metrics`' `summary`, given each
    importer's sources (`importService.ledgerSources`), so a number whose
    events the ledger can't see reads its source's charts, or waits. The
    cohorts are those that began in the window (`grain` day, week or
    month); the campaigns are the store's campaign facts by tag, and
    `campaignsSource` the source that declares them; `minReadable` is the
    denominator below which a rate is marked too few; each
    number carries its definition's key beside `definitions`. `freshness`
    gives each source's latest import that succeeded, the last day the
    ledger has from it (`through`) and the window's days it has nothing
    for (`missing`).
- `src/routes/changes.ts`: a project's changes and the questions asked of
  them.
  - `GET /api/projects/:slug/changes`: the changes, newest first, each with
    its experiments and each experiment's `result`, `@piggy/metrics`'
    `compare` over the ledger, computed here and never stored; and
    `filters`, the dimensions each rate can be read in one value of.
  - `POST /api/projects/:slug/changes`: a change by hand (`NewChange`).
    Marking a listing version live records one itself (`PATCH …/versions/:id`).
  - `DELETE /api/projects/:slug/changes/:id`: 409 while an experiment points
    at it.
  - `POST /api/projects/:slug/changes/:id/experiments`: a question
    (`NewExperiment`); a filter its rate can't be read by is a 400.
  - `DELETE /api/projects/:slug/experiments/:id`.
- `src/routes/listings.ts`: a project's App Store page (`@piggy/listing`).
  - `GET` and `POST /api/projects/:slug/listings`: its localizations. A new
    one is scored in its locale's own region until others are ticked.
  - `GET …/listings/:locale`: the listing, its versions newest first (each
    one's fields read by the field table), and the demand its score reads:
    the project's terms and the term board's rows in the listing's own
    countries (`readCells`, shared with the board's route).
  - `PATCH …/listings/:locale`, `{ countries }`: the countries ticked.
  - `POST …/listings/:locale/versions`, `{ fields, note }`: a new version.
    No route edits one: a change is a new version.
  - `PATCH …/versions/:id`, `{ state }`: the state alone. Marking one live
    retires the live one.
  - `GET …/versions/:id/export`: the fields as plain text, in App Store
    Connect's order.
- `src/routes/links.ts`: a project's links to the App Store
  (`@piggy/links`). Each link's `url` is Apple's campaign link of the
  project's own App Store id and the App Store Connect connection's
  `providerToken` (read through the store's `settingsOf`, no secret
  opened); `missing` names what is still left out, once for the project.
  - `GET` and `POST /api/projects/:slug/links`, `{ channel, name, note? }`:
    its live links, oldest first, and a new one, its token made from the
    channel and the name (`campaignToken`) among every token the project
    has given.
  - `PATCH …/links/:id`, `{ name?, note? }`: the token never changes.
  - `DELETE …/links/:id`: archives the link; nothing deletes one.
  - `GET …/links/counts?from&until`: each live link's page views and
    first-time downloads in the window, by its token, from the ledger's
    `store.campaign_page_views` and `store.campaign_downloads`, with the
    rate between (`linkCounts`).
  - `GET /api/projects/:slug/links.json`: every live link's token, channel,
    name and URL, and `missing`, for a site's build to read. It is behind
    the owner's sign-in like the rest.
- **The door** (`src/door/`): agents work Piggy through MCP at `/mcp`,
  never through `/api` and never in its database.
  - `mcp.ts`: the official SDK (`@modelcontextprotocol/sdk` 1.32.2, which
    implements the spec's revision **2025-11-25**) behind `@hono/mcp`'s
    `StreamableHTTPTransport`, stateless: each POST gets a server of its
    own and is answered as JSON; GET and DELETE answer 405, as a server
    that keeps no sessions does. A request without a live agent's key in
    `Authorization: Bearer <key>` gets 401 and never reaches the server; one
    with it marks the agent seen. The server lists only the door tools the
    agent's scopes open (`tools/list`), and calls each through `callDoorTool`.
  - `keys.ts`: a key is `pig_` and 32 random bytes in base64url, shown once
    and never stored or logged: the agent table keeps its sha256 and its
    first eight characters. `@piggy/secrets` redacts one by its shape.
  - `tool.ts`, `registry.ts`: **the door tools registry**
    (`defineDoorTool`): each has a `name`, a `scope` (or `any`), an
    optional `cap`, its `input` and `output` (zod objects; the output is
    sent as structured content and as JSON text, and a field it doesn't
    name never leaves), MCP's annotations (`destructiveHint` is `false` by
    type), and `run(services, call, input)`. A write (not read-only) gains
    `idempotencyKey` in its input, once, in `defineDoorTool`. `call` is the
    agent, and `project(slug)`, which refuses a project that doesn't exist
    or isn't the agent's alike, so one outside its list is never read.
  - `tools/`: the door tools, by scope: `door.whoami` (any);
    `projects.list`, `project.get`, `numbers.read`, `changes.list`,
    `tools.list`, `runs.get`, `runs.list` (read); `runs.start` (research,
    cap `runs.start`); `changes.propose` (propose, cap `proposals.make`),
    `proposals.get`, `proposals.list` (an agent sees only its own);
    `tasks.next`, `tasks.done`, `tasks.release` (tasks). Each calls the same
    function as the console (`src/work/`).
  - `call.ts`: **the one path of every call.** The agent's scopes must open
    the door tool; the input must pass its schema (a refusal is zod's
    message, by field). A read runs and is counted, one log row per agent,
    door tool and day. A write holds the agent's lock for its transaction:
    a key already used answers the first call's result (another input
    under it is refused), a cap counts the agent's successful calls of its
    door tools since midnight UTC and refuses with the limit and when it
    resets, and the write runs and is logged with its key and result. Every
    refusal says why in one line, and is logged; a failure is logged with
    its error, and the agent is told only that it failed.
  - `caps.ts`: a cap's use today, for `door.whoami` and the Agents page.
  - `playbooks.ts`: **the playbook**: the markdown files of
    `playbooks/<slug>/` (`PIGGY_PLAYBOOKS`, the repository's own unless the
    box's bundle carries them), served read-only as MCP resources
    (`playbook://<slug>/<file>`, `resources/list` and `resources/read`, for
    the projects the agent may reach) and as `playbook.read` (read).
  - `tools/outreach.ts`: `outreach.send` (outreach, cap `outreach.send`),
    `outreach.classify` (outreach), `outreach.thread` and `playbook.read`
    (read). `outreach.send` is `src/work/send.ts`'s `sendDraft`. Its
    `src/work/outreach.ts` `prepareDraft` runs the send rules of
    `@piggy/outreach`, in order, from facts it gathers (the creator, the
    program, the thread, the day's cap from the ramp at the moment it goes,
    the agent's cap, the suppression list, the mailbox), then composes the
    message (Piggy's first line, the footer, the unsubscribe link, signed
    for the project) for the recipient's next window; `queueDraft` writes
    it. While the program's `pitchReviews` is above zero, a pitch the rules
    let through becomes a `pitch` proposal instead; follow-ups and
    replies never wait. Every message the door returns shows "[unsubscribe
    link]" where a link was (`MessageOut`), so no agent can use one.
- **Outreach**: `GET /api/projects/:slug/outreach` (today
  against the cap and the ramp, the mailbox and whether it is paused, the
  queue, the threads, the suppressions as counts and hashes),
  `GET …/outreach/threads/:id`, and `POST …/outreach/unpause`. Nothing is
  sent from here.
- **Unsubscribe, `/u/:token`,** outside the owner's session: the token is a
  signed reference to the message (`@piggy/secrets`' `signReference`,
  owned by `<project id>/unsubscribe`). `GET` shows one plain page with
  one Unsubscribe button and changes nothing (a mail scanner unsubscribes
  no one); once the address is suppressed, it says so. `POST` (that
  button, or the one-click header) suppresses at once and answers 200.
  Neither expires.
- **The `pitch` kind** (`src/proposals/pitch.ts`): one waits per creator.
  Its `approval` runs the send rules again, so a pitch they refuse today
  waits, with the rule's sentence; `apply` queues it as `outreach.send`
  would and counts `pitchReviews` down by one, in the approval's
  transaction. Declining keeps the owner's note, which `proposals.get` gives
  back. A kind's `approval` reads the database and the whole proposal, and
  `apply` and `approval` reach the pages' address and the signed
  references besides (`KindServices`).
- **The proposal kinds** (`src/proposals/`, `defineProposalKind`): `kind`,
  `title`, `payload` (zod), `summary(payload)` and
  `apply(services, proposal) → { ref }`, run once inside the approval's
  transaction. The first kind is `change`: approving records the change
  (`changes.record`) with the proposal's id as its `ref`. The
  console shows a payload by the kind's view, in its own view table.
- `src/work/`: **one path per effect.** What a console route and a door
  tool both do is one function here: a project's numbers (`numbersOf`),
  its changes (`changesOf`), starting a run (`startRun`), describing a
  tool, proposing, approving and declining (`proposals.ts`: if `apply`
  throws, the proposal is `failed` with the error and nothing else is
  written), making, re-keying and revoking an agent (`agents.ts`), and the
  action log (`log.ts`: every row's input through the redaction;
  `ownerDid` for the owner's decisions).
- `src/routes/agents.ts`, `proposals.ts`, `tasks.ts`, `door.ts`: the
  owner's side of the door.
  - `GET` and `POST /api/agents`: each agent (never its key's hash) with
    its caps' use today; making one (`NewAgent`: name, title, scopes,
    caps, projects) answers `{ agent, key, address }`, **the key once**, and
    the door's address (`<PIGGY_PUBLIC_URL or BETTER_AUTH_URL>/mcp`).
    `POST …/:name/key` replaces the key (the old one is refused at once);
    `POST …/:name/revoke` revokes it. `GET …/:name`: the agent and its
    action log, newest first.
  - `GET /api/proposals` (each with its agent, project and kind's title),
    `GET /api/proposals/count` (how many wait), and
    `POST /api/proposals/:id/approve` and `…/decline`, `{ note? }`: the
    owner's only. 409 with the sentence when it is no longer waiting
    (expiry is read from `expires_at` on each list and decision).
  - `GET` and `POST /api/tasks` (`NewTask`: an `ask`, its project and
    assignee optional), `POST /api/tasks/:id/drop`.
  - `GET /api/door`: the door's address, each scope with the door tools it
    opens, the caps and their defaults, and the proposal kinds, from the
    registries.
  - Every owner decision here is a row of the action log, `actor: owner`.
- `src/env.ts`: the api needs `PIGGY_SECRET_KEY` (32 bytes of base64)
  to start; it seals and opens every connection's secret.
  `PIGGY_PUBLIC_URL` (https, optional) is where the world reaches Piggy,
  once it can; a webhook's URL is made from it.
- `src/testing.ts`: `testServices(db, { …only what differs })`, the
  services every database test builds on: the quiet queue, the signed-in
  owner, a fresh keyring, an imports service, a fetch that throws, a
  silent log, no public address, two-factor not required; and
  `totpCode(secret)`, the code an authenticator shows now, for tests
  (exported as `@piggy/api/testing`).
- **Logging:** `services.log` is `@piggy/secrets`' `jsonLog`, which
  removes every field named like a secret, and secrets written into text,
  from each line. An unexpected error is logged through it and answered
  `500 { error: "internal" }`, with no detail.
- `src/auth.ts`: Better Auth, email and password, sign-up closed over HTTP,
  and the owner's two-factor (the `twoFactor` plugin, TOTP and ten backup
  codes, under `/api/auth/two-factor/*`). Turning it on takes the password,
  then a code to confirm; turning it off takes the password and a code,
  which a `before` hook checks (the authenticator's or a backup code, by
  `@piggy/core`'s `twoFactorCodeKind`). `authService` is what the routes
  are given of it.
- `src/two-factor.ts`: with `PIGGY_REQUIRE_TWO_FACTOR=true` (the box's
  setting), every owner route but `/api/session` answers
  `403 { error: "two-factor first", reason }` until the owner has turned
  two-factor on. `GET /api/session` answers `{ user, twoFactorFirst }`.
  Unset on the Mac, and nothing changes.
- `src/scripts/owner-create.ts`: `pnpm owner:create`, run by the owner in the
  terminal (`--from-env` makes the test owner from `.env.local`).
- `src/scripts/seed.ts`: `pnpm db:seed [file]`, one seed file (`src/seed.ts`'s
  `SeedFile`; with no file, the sample's, `seed/tidewise.json`): the
  project, its watches (disabled, each tool's inputs made from the
  project's context by the script's line for it), and, only while the
  project has no listing, its first draft; the program's portal settings
  where it has none; and the theme from `<PIGGY_PORTAL_FILES>/<slug>/theme.css`.
  It never overwrites. A live listing version that no change points at yet
  (one marked live before Piggy recorded changes) is recorded once, on the
  seed's day.

`pnpm dev` serves `/api` on 4311 behind Vite; `pnpm start` serves the built
console and `/api` together on 4310.
