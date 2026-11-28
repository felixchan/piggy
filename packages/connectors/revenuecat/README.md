# @piggy/connector-revenuecat

Kind `revenuecat`: what people pay, through RevenueCat's REST API v2.

- **Settings:** `projectId`, from the address of any page of the project.
- **Secret:** `apiKey`, a v2 secret key (`sk_…`), every permission read
  only.
- **Check:** `GET https://api.revenuecat.com/v2/projects/{projectId}/apps`
  with `Authorization: Bearer <apiKey>`. RevenueCat's own error message is
  kept in the failure.
- **Webhook:** RevenueCat can send each event as it happens
  (`POST /api/hooks/revenuecat/<project slug>`). It needs a public
  address, so it is built and switched on later; its `help` says how.
  - Its `Authorization` header is a secret Piggy makes for the
    connection and shows once (`@piggy/connections`' `makeWebhookSecret`).
    An event without it is refused.
  - **Signature:** if HMAC signing is on in RevenueCat, its signing secret
    is saved with the key (`webhookSigningSecret`, optional). Then each
    event's `X-RevenueCat-Webhook-Signature` (`t=<unix>,v1=<hex>`) must be
    an HMAC-SHA256 of `<t>.<the body as it came>`, `t` within five minutes
    (`signature.ts`, from RevenueCat's webhooks page, read 2026-10-30).
