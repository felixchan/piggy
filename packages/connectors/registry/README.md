# @piggy/connectors

The one list of connectors, like `@piggy/registry` for tools:
`connectors`, `getConnector(kind)`, `isConnectorKind`, and the types
`ConnectorKind` and `ConnectorOf<K>` (a connector with its own settings and
secret types, so `openConnection` returns them typed).

**Adding a connector** is a package under `packages/connectors/<kind>/`
exporting a `defineConnector(...)` (core), plus one line here. The
`connection` table, the api, `@piggy/connections` and the console's
Connections section read nothing else.

A connector declares:
- `kind`, `title`, `summary`;
- `settings` and `secret`, zod objects. Each field carries its form in
  `.meta({ title, description, placeholder, multiline })`, as the last
  call; both must parse their own output again;
- `help`: the steps the owner takes to get the key, each with the page's
  address where there is one;
- `check({ settings, secret }, ctx)`: one cheap authenticated call through
  `ctx.fetch`, returning `passed` or `failed(reason, message)`. It throws
  only when the network does; the caller records that as `unavailable`.
- optionally `webhook`, `recordings` (replies shaped like the service's,
  for `PIGGY_FETCH=fixtures`: the api's and the worker's fixture fetch
  read every connector's) and `purpose` (`source` by default; `service`
  for an account Piggy acts through and never imports, Mercury and the
  gmail mailbox, which a project's Imports leave out).

The connectors are `app-store-connect`, `revenuecat`, `search-console`,
`mercury` and `gmail`.

## The payout providers

`payoutProviders` lists the creator program's payout providers, each a
`PayoutProvider` (`@piggy/creators`) over one of the connectors above:
`mercury` (`@piggy/connector-mercury`'s `mercuryPayouts`). A program names
its provider by that kind (`payoutProvider`, `mercury` by default);
`payoutProviderFor(program, currency)` gives it, or why its payouts are
refused (a kind Piggy doesn't know, a currency the provider doesn't pay in).
Adding one is its declaration beside its connector, and one line here.
