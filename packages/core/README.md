# @piggy/core

The model: tools, runs, watches and projects, as types and zod schemas.
It is pure. It has no I/O and imports nothing Node-only, so the api, the
worker and the console all read it.

It is the kernel: the contracts a tool, a connector and an importer are
written against, and the record they write. Each domain lives in its own
package: the creator program and its payouts in `@piggy/creators`, the
agents' scopes and caps in `@piggy/door`, outreach in `@piggy/outreach`,
the email kinds in `@piggy/mail`, the listing in `@piggy/listing`, links
in `@piggy/links` and moments in `@piggy/tool-moments`. Its only
dependency is zod.

- `tool.ts`: `defineTool`, `Tool`, `ToolContext`, `Log`, `USER_AGENT` (what
  the gentle fetch sends on every request), and `Recording` (the replies a tool's fetch can be replayed
  from: JSON, text or bytes, matched by host, path and query).
- `two-factor.ts`: `twoFactorCodeKind`, a two-factor code by its form: six
  digits are the authenticator's (`totp`), anything else a backup code.
- `connector.ts`: `defineConnector`, `Connector`, `ConnectorContext`, and
  what a check returns: `passed`, or `failed(reason, message)` with a
  reason from `checkReasons` (`secret`, `refused`, `forbidden`, `missing`,
  `unavailable`, `unexpected`; `reasonOfStatus` reads one from an HTTP
  status). A connector's settings and secret are zod objects whose fields
  carry their form in `.meta({ title, description, placeholder, multiline })`;
  `formFields` reads it. Also the connection statuses (`unchecked`, `ok`,
  `failing`) and the api's `SaveConnection` body. A connector is pure: its
  `check` reaches the world only through `ctx.fetch`. A connector whose
  service sends its events itself has a `webhook`: its help, and an
  optional `verify(delivery, secret, now)` for a signature. The
  `Authorization` header it is set to send is a secret Piggy makes, kept
  by `@piggy/connections`.
- `project.ts`: `ProjectContext`, the six project hues, `Slug`. A project
  knows nothing about tools.
- `storefront.ts`: the App Store storefronts, with Apple's `storeFrontId`
  for each. Every country input checks against it.
- `rank.ts`: `rankMoves`, each entry's move (up, down, same, new, gone)
  between two runs of a ranked list. Every ranked tool compares through it.
- `run.ts`, `watch.ts`: statuses, triggers, and the bodies the api takes.
- `canonical-json.ts`, `sha256.ts`, `input-key.ts`: a run's question as a
  key, `sha256(id@version:canonicalJson(input))`, in Web Crypto.
- `metric.ts`: **the metric registry.** Each metric is a row: its title, its
  unit (`count`, `money`, `ratio`, `seconds`, `position`; money is in the
  project's currency, `ProjectContext.currency`, USD unless set), how it adds up
  (`sum`, `last`, `mean`, or `{ weightedBy: <metric> }`), the dims it may
  carry, and the zone its source reports days in. Adding one never touches
  the arithmetic (`@piggy/metrics`).
- `ledger.ts`: what the ledger holds. A `fact` is a number a source reports
  for a day; a subscriber's `event` is one thing that happened to one
  anonymous subscriber (the event types, periods and environments are
  tables here; the periods are RevenueCat's five: `trial`, `intro`,
  `normal`, `promotional`, `prepaid`). `LedgerRow` is what an importer yields; `dimsKey` is the
  hash a fact's dims are unique by.
- `importer.ts`: `defineImporter(connector, spec)`, `Importer`,
  `ImporterContext`, `lastDays(n)` (the default window, the last 7 complete
  days again), the import statuses and triggers (`manual`, `schedule`,
  `webhook`), the daily schedule, and `rowCheck`: every yielded row is
  checked against the registry and against what its importer declared.
  An importer whose source sends events itself has `receive(body)`: one
  webhook delivery read into rows, with what it carried that the ledger
  doesn't keep (`Received`), or `DeliveryRefused`.
- `day.ts`: calendar days as `YYYY-MM-DD`, and the steps between them.
- `connector.ts`' connector may carry `recordings` (answered with
  `PIGGY_FETCH=fixtures`) and a `purpose` (`connectorPurposes`: `source`
  by default, `service` for Mercury and the gmail mailbox, which a
  project's Imports leave out).
