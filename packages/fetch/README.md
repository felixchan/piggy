# @piggy/fetch

The gentle fetch: how anything in Piggy reaches another service. The
worker hands it to every tool as `ctx.fetch`; the api hands it to every
connection check.

- `gentle.ts`: `gentleFetch(inner, rates)`, a token bucket per host, or
  per limit where a host limits some of its paths apart. A call that finds
  its bucket empty waits its turn. **A redirect is a request:** it follows
  redirects itself (`redirect: "manual"` to `inner`), taking a token for
  each hop, at most five. **A 429 is honoured:** when its `Retry-After`
  says how long (seconds or a date, two minutes at most), the request
  waits that long and asks again, with a token, up to three times.
- `bucket.ts`: the token bucket, `perMinute` calls a minute, refilled
  evenly.
- `rates.ts`: the host table (`itunes.apple.com`: 20 a minute,
  `apps.apple.com`: 10, …). A host not named gets the default, 60.
  `perMinuteOf(host)` reads it; the term board's refresh estimate reads
  its pace there too. `paths` holds the hosts that limit some paths apart:
  RevenueCat's charts (20 a minute) and its customers and subscriptions
  (240), each a bucket of its own, found by `limitOf(url)` from the
  path's segments (`*` stands for one).
- `replay.ts`: `replayFetch(recordings)`, which answers from recordings
  (matched by host, path and the most specific query) and never reaches
  the network. A recording may carry `headers`, such as a 301's
  `location`.
- `index.ts`: `fetches`, the table `PIGGY_FETCH` chooses from: `live` or
  `fixtures`. Both go through the gentle fetch.
