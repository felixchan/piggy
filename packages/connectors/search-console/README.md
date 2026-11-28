# @piggy/connector-search-console

Kind `search-console`: what people search on Google, through the Search
Console API, **as a service account**: the owner adds its email as a user of
their property, and the machine needs no one to press Allow.

- **Settings:** `siteUrl`, as Search Console writes the property:
  `sc-domain:example.com`, or a URL prefix ending in `/`.
- **Secret:** `serviceAccount`, the JSON key file's whole text, kept as
  given. `serviceAccountOf` reads `client_email`, `private_key` and
  `private_key_id` from it.
- **The token:** `grantToken` is the one way Piggy gets the service
  account's access token. The check asks through it, and so does the
  importer (`@piggy/importer-search-console`).
- **Help:** the property must be verified first (only a verified owner can
  add users), then the service account's `client_email` is added as a
  Restricted user under Settings, Users and permissions.
- **Check:**
  1. `grantToken`: `signAssertion` signs an RS256 JWT with `jose` (`iss` the account's
     email, `aud` the token endpoint, scope `webmasters.readonly`, an
     hour, `kid` the key's id), and posts it to
     `https://oauth2.googleapis.com/token` as the JWT bearer grant.
  2. `GET https://searchconsole.googleapis.com/webmasters/v3/sites` with the
     access token. The site must be listed (else reason `missing`), and not
     as `siteUnverifiedUser` (else `forbidden`).
- The token endpoint is always Google's own; the `token_uri` in the file is
  not followed.
