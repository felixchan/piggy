# @piggy/connections

A project's connections: the accounts Piggy reads for it, and **the one
place a secret is sealed or opened.** It binds the `connection` table
(`@piggy/db`), the keyring (`@piggy/secrets`) and the connectors
(`@piggy/connectors`). The api and the worker each make a store; the
console never imports this package.

```ts
const store = connectionStore({ db, keyring: keyringFromEnv() });
```

## For the importers: `openConnection`

```ts
const { settings, secret } = await store.openConnection(projectId, "revenuecat");
// settings: { projectId: string }   secret: { apiKey: string }
```

- Returns the connection's settings and its decrypted secret, **typed by
  its connector** (`OpenedOf<ConnectorOf<K>>`), both parsed again by the
  connector's schemas.
- Throws `NotConnected` (`projectId`, `kind`, `why: "none" | "no-secret"`)
  when there is nothing to open. An importer catches it and says the
  project isn't connected yet.
- Throws `SecretRefused` (`@piggy/secrets`) when the secret won't open:
  the master key changed, or the row was altered.
- It lives here, not beside the queue in `@piggy/db`, because it needs the
  connectors and the keyring, and `db` depends on neither.

## For the api

- `list(projectId)`: every connector, each a `ConnectionView`: its title,
  summary, help, its form (`formFields` of its settings and secret), and
  the project's connection where there is one: `saved`, `settings`,
  `hasSecret`, `status`, `lastCheckedAt`, `lastError`. **Never the
  secret.**
- `save(projectId, kind, { settings, secret? })`: values already checked
  by the connector's schemas. The secret is sealed for
  `<projectId>/<kind>`; leaving it out keeps the stored one. The status
  starts over at `unchecked`.
- `check(projectId, kind, ctx)`: opens the connection, runs the
  connector's check through `ctx.fetch`, and records `ok`, or `failing`
  with `"<what's wrong>. <detail>"`, redacted. A network error is
  `unavailable`; a secret that won't open is `secret`. Only
  `NotConnected` is thrown. A connection that turns ok asks the queue for
  what its kind wakes (`wakes.ts`, a registry by kind: App Store Connect
  wakes `offers.make`, Gmail its mailbox's reading); the api's store is
  given the queue, the worker's checks nothing.
- `settingsOf(projectId, kind)`: the saved settings alone, typed by the
  connector (`SettingsOf<K>`), read without opening the secret, or
  undefined while none are saved or once they no longer parse. A project's
  links read the App Store Connect connection's `providerToken` through it.
- `remove(projectId, kind)`, and `failing()`: every project's failing
  connections, for home.

## For a webhook

A connector with a `webhook` (RevenueCat's) gets a second secret, which
**Piggy makes**: the value the service is set to send as its
`Authorization` header. It is sealed apart (`webhook_secret`, bound to
`<projectId>/<kind>/webhook`), so a new key leaves it.

- `makeWebhookSecret(projectId, kind)`: makes a fresh one (32 random
  bytes, base64url), replacing any before, and returns
  `{ connection, authorization }`. **The value is returned this once and
  never shown again.** The key must be saved first (`NotConnected`).
- `authorizeDelivery(projectId, kind, delivery, now?)`: whether a
  delivery is the service's. Its `Authorization` header must be the made
  secret, compared in constant time; then the connector's own
  `webhook.verify` (a signature) must hold. False, never a throw, for
  anything missing or unopenable.
- A `ConnectionView` carries `webhook: { help, made } | null`.
