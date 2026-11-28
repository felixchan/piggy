# @piggy/console

The dashboard: Vite, React 19, TanStack Router (file-based, typed routes),
TanStack Query, and the kit from `@piggy/ui`. No CSS of its own and no
`style={{…}}`.

- `src/routes/`: the pages. `__root.tsx` holds `?project=<slug>`, carried
  by every link.
  - `sign-in.tsx`: the password, then, when the owner's two-factor is on,
    a code: six digits are the authenticator's, anything else a backup code
    (`@piggy/core`'s `twoFactorCodeKind`, `src/lib/two-factor.ts`).
  - `_app.tsx`: the signed-in shell. When the session says
    `twoFactorFirst` (the box's `PIGGY_REQUIRE_TWO_FACTOR`, and two-factor
    still off), every page sends the owner to Settings, and the shell shows
    nothing else.
- `src/settings/two-factor.tsx`: Settings' Two-factor card, one view per
  step in its table: off; the password; the QR code and its secret,
  waiting for a code; the backup codes, shown once; on; and turning it off,
  with the password and a code.
- `src/components/`: the sidebar, the project switcher, the data tables.
  - `connections.tsx`: a project's Connections section, one card per
    connector, built from the form the api sends (`formFields` of the
    connector's schemas): its status and last check, the settings, the
    secret (a password input, or a textarea for a key file) which is
    **write-only** and shows "Saved", never its value, Save, Check and
    Remove, and the connector's help, collapsed. The console never imports
    a connector or sees a secret. A setting that mirrors a project field
    (`fromProject`, App Store Connect's app id) starts from the project's
    value while its own is empty, and one line names both when the saved
    one differs; nothing is saved until Save is pressed.
  - `imports.tsx`: a project's Imports section, beside Connections: a
    list, one item per source, stacking on a phone, saying when it imports by itself (or why not yet), its
    latest import (when, its days, its rows, its status or error), and
    **Run now**, disabled with the reason while the source can't run. It
    polls while an import is queued or running. The numbers themselves are
    the Numbers page.
  - `failing-connections.tsx`: home's "Needs you: failing connections".
  - `qr-code.tsx`: a QR code drawn as SVG from `uqr`'s encoding (MIT,
    0.1.3), dark modules on a light ground in both themes (the `qr-*`
    tokens), so it scans from the screen and prints as it is.
- `src/routes/_app/projects/$slug_.links.tsx`: a project's **Links**: one
  tagged App Store link per place that points to the app. Each row shows
  its name, channel and token, its URL with Copy, its page views,
  first-time downloads and rate over the range in the URL (`?days=7`,
  `28` by default, or `90`, ending yesterday), its QR code once the URL is
  whole, and Archive. One line says what every URL still lacks (the app id,
  the provider token), and one says Apple shows a number only from five.
  **New link** asks for the channel and the name. The list stacks on a
  phone.
- `src/routes/_app/projects/$slug_.numbers.tsx` and `src/numbers/`: a
  project's Numbers, one window of the ledger in six sections, in order:
  freshness, the funnel, subscriptions at the window's end, any metric over
  time (one line chart, its five largest lines and "other"), the cohorts,
  and the campaigns. Everything comes from the api's `ledger/summary` and
  `ledger/series`: every number with its definition beside it, a rate with
  its fraction and the "too few" mark, a number no source gave as "Not
  connected" or "No data", never 0. A section nothing fills yet says in one
  line which source would, linking to Connections (`#connections`). The
  window (last 7, 28 or 90 complete days, or two dates), the series'
  grain (day by default), the sandbox switch, the metric, its split, and
  the cohorts' own grain (week by default) and anchor live in the search
  params (`NumbersSearch`).
- **The door's pages** (`src/door/`, `src/proposals/`), built from the kit
  alone:
  - `/waiting`, **Waiting on you**, first in the sidebar with its count
    (`proposals/count`): the waiting proposals, newest first, each with its
    summary, agent, project, payload by its kind's view, when it expires,
    a note, Approve and Decline; below, the decided ones, with what
    applying made (a change's links to its project's Changes) or why it
    failed. Home's card says how many wait and the newest three.
  - `src/proposals/`: **the proposal view table**, each kind's view by kind
    (`defineProposalView`: the payload, checked by the kind's schema, and
    what approving made). A payload no view can read is shown as it came.
    The test checks a view exists for every kind in the api's registry
    (`@piggy/api/proposals`).
  - `/agents`: each agent's name, key prefix, scopes, caps today and last
    seen; **Make an agent** (name, title, scopes with their lines from
    the door's registry (`@piggy/door`), projects, caps with the registry's defaults faint)
    shows the key once (`KeyOnce`), with the door's address and Copy for
    each and both; the scopes and the door tools each opens, from
    `GET /api/door`. `/agents/$name`: its facts, **Replace key** (the new
    key shown once), **Revoke**, and its action log, newest first.
  - `/tasks`: **Write a task** (title, what to do, project, for one agent or
    any, due), and the tasks by status, each with who has it, its body,
    its result, and Drop while open or claimed.
  - `src/lib/door.ts`: the statuses' badges, an action log row in one line
    (a day's reads by their count), and the caps a form sends.
- **Outreach**: `/projects/$slug/outreach`, today's sends
  against the day's cap and where the ramp stands, the mailbox's health
  (Paused, with Unpause), the queue with when each message goes in its
  recipient's time, the threads newest first, and the suppression list as
  counts by reason and hashes, never addresses. There is no Send: every
  message is an agent's, through the send rules.
  `/projects/$slug/outreach/$threadId`: a thread's messages in order, each
  as it went or came. A creator's page lists their threads; the Program
  page edits the sending settings. `src/lib/outreach.ts`: the badges, when
  a message goes in its recipient's zone, the window and the ramp in words.
- `src/tools/<id>/`: each tool's view module; `src/tools/index.ts` maps
  tool ids to them.
- `src/lib/api.ts`: `hono/client`, typed from the api's routes.
- `src/lib/imports.ts`: an import's days ("Oct 22 – 28, 2026"), rows, and
  schedule line.
- `src/lib/links.ts`: the Links page's ranges and windows, and its lines;
  `tokenAnchor`, where a campaign token stands on Numbers and on Links, so
  each campaign row and each link points at the other by token alone.
- `src/lib/numbers.ts`: the Numbers page's pure parts, tested in
  `numbers.test.ts`: the window, the chart's caption from a metric's
  `addsUp` ("A week is the sum of its days."), the missing-day sentence,
  values by unit, the cohort shading's five steps, and a series as the
  chart's rows, coloured `--series-1…5` and a muted "other".
- `src/lib/connections.ts`: a card's state (not connected until a secret
  is saved), its form's text, and the body of a save (the secret only when
  something was typed).
- `e2e/smoke.spec.ts`: the smoke in `pnpm check:full`, on `pnpm start`, its
  own database (`piggy_test_e2e`) and port 4319, with recorded replies.
  Its last steps write the sample ledger (`@piggy/ledger-sample`) into
  that database, read Tidewise's Numbers, then add a change on Tidewise,
  ask its default question and read the answer: the verdict, both sides'
  days and the caveat. Its last step makes an agent on Agents, reads its
  key once, has it propose a change through `/mcp` with a plain JSON-RPC
  call, approves it on Waiting on you, and finds the change on Tidewise's
  Changes.
- `e2e/pictures.spec.ts`: every page, light and dark, at 1440 and 375:
  `PIGGY_PICTURES=1 PIGGY_PICTURES_DIR=<dir> pnpm exec playwright test --project pictures`
  against a running console. `PIGGY_PICTURES_PROJECT=<slug>` pictures
  another project's page, and `PIGGY_PICTURES_ONLY=12-project` keeps only
  the pages whose names start so. With another project, its Numbers page
  is pictured beside Tidewise's (`17-project-<slug>-numbers`, and over 90
  days with its changes marked, `-numbers-90`); the Changes
  page is the named project's (`18-project-<slug>-changes`).
- `e2e/pictures-setup.ts`: before Tidewise's pictures, on a look database
  already migrated, seeded and given the owner: the sample ledger with
  three campaign tokens and two lifts, three links that carry the tokens,
  so Numbers' campaigns and the Links page both show rows, and four
  changes and a listing version marked live today, with questions, so the
  Changes page shows a result of each verdict and Numbers its marks.
  `DATABASE_URL=<…/piggy_test_<namespace>_look> pnpm exec tsx e2e/pictures-setup.ts`
- `e2e/pictures-door.ts`: before the door's pictures (`19-…`), on the same
  look database: Assistant and Grok, two change proposals waiting and one
  failed, three tasks (open, taken, done), and Assistant's log. The pictures'
  `19-key-once` makes an agent at each theme and width to show its key
  once.
- `e2e/pictures-outreach.ts`: before the outreach pictures (`22-…`), on
  the same look database: Tidewise's mailbox recorded ok, five creators'
  threads (a reply, a follow-up queued, two pitches queued, an unsubscribe
  and a bounce), and Ada's pitch waiting on the owner (`22-waiting-pitch`). It
  prints `PIGGY_PICTURES_THREAD`, `PIGGY_PICTURES_UNSUBSCRIBE` (a link
  opened: one button) and `PIGGY_PICTURES_UNSUBSCRIBED` (a link already
  used), for the pictures.
- The pictures' `18-two-factor` turns the owner's two-factor on at each
  theme and width (off, the QR code, the backup codes, on), making each code
  with `@piggy/api/testing`'s `totpCode`, then turns it off again.

Playwright drives the installed Chrome (`channel: "chrome"`).
