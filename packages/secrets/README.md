# @piggy/secrets

The keys the owner gives Piggy, kept apart. Node crypto, so it is never in
core and never reaches the console: **the api and the worker read
secrets; the console never sees one.**

- `box.ts`: AES-256-GCM.
  - `seal(keyring, plaintext, owner)` makes `{ ciphertext, version }`: a
    random 12-byte nonce per seal, then the ciphertext, then the 16-byte
    tag, in base64. `owner` (a connection's `<project id>/<kind>`) is
    authenticated but not stored, so a ciphertext copied onto another row
    will not open.
  - `open(keyring, sealed, owner)` gives the plaintext back, or throws
    `SecretRefused`: changed, sealed under another key, for another owner,
    or under a key version the keyring lacks.
  - The master key is `PIGGY_SECRET_KEY` in `.env.local`, 32 bytes of
    base64 (`openssl rand -base64 32`). `keyringFromEnv()` reads it as
    version 1. `secret_version` names the key that sealed a row, so a
    rotation later adds version 2, re-seals, and drops 1.
- `redact.ts`: the redaction rule.
  - `redact(value)` removes every field named like a secret (`secret`,
    `password`, `token`, `authorization`, `privateKey`, `apiKey`,
    `serviceAccount`, …) at any depth, and redacts every string.
  - `redactText(text)` removes secrets written into text: PEM keys, JWTs,
    bearer tokens, `sk_` keys, an agent's door key (`pig_`), and `name=value` or `"name": "value"` where
    the name is a secret's.
  - `describeError(error)`: an error's message, redacted, safe to store or
    show.
  - `jsonLog(write?)`: the log the api writes (and the worker can), one
    JSON line per call, passed through `redact`.
- `reference.ts`: **signed references**, for a link given outside (the
  unsubscribe). `signReference(keyring, owner, id)` signs a record's uuid
  with the owner's own key (an HMAC of the keyring's key and the owner),
  carrying the key's version; `readReference(keyring, token)` gives the id,
  and `signedFor(owner)` checks it, in constant time. They never expire.
