# @piggy/connector-mercury

Kind `mercury`: paying creators, through Mercury's API v1.
**Shaped from Mercury's documentation, not yet recorded**: the owner has no
sandbox token yet, and the rehearsal's first sandbox calls replace the
recordings (`fixtures/README.md`, `MERCURY_RECORDED`).

- **Settings:** `environment` (`sandbox`, the default, at
  `https://api-sandbox.mercury.com/api/v1`, or `production`, at
  `https://api.mercury.com/api/v1`; a token works only in its own),
  `accountId` (the account creators are paid from), `storeNames` (what a
  store's payout arrives under, for the check: `Apple, Google` by default).
- **Secret:** `token`, which begins `secret-token:`; the whole of it is
  sent as `Authorization: Bearer <token>`.
- **Check:** `GET /accounts`; the account id must be among them.
- **Help:** the sandbox's own token; in production a read-write token
  allowed only from the droplet's address (a direct send needs an
  allowlisted IP); a second person on the account to approve wires abroad.

## The client (`client.ts`)

| Function | Mercury's call |
|---|---|
| `accounts()` | `GET /accounts` |
| `send(method, send)` | `POST /account/{id}/transactions`: `recipientId`, `amount` in dollars, `paymentMethod`, `idempotencyKey`, `note` |
| `requestSend(send)` | `POST /account/{id}/request-send-money`, with the contractor `purpose`: the only way to send an international wire |
| `request(id)` | `GET /request-send-money/{id}` |
| `transaction(id)` | `GET /account/{id}/transaction/{id}` |
| `transactions(since)` | `GET /account/{id}/transactions?start=…`, page after page |
| `recipients()`, `recipient(id)` | `GET /recipients`, `GET /recipient/{id}` |
| `invite(invite)` | `POST /recipients/invites`, `requireTaxDocument` and `sendEmail` on |
| `inviteOf(id)` | `GET /recipients/invites/{id}` |

- **Amounts** go as dollars, exactly: whole cents ÷ 100 (`dollarsOf`).
- **A refusal** is `MercuryRefused` with the status and Mercury's words:
  409 is a reused idempotency key; 400 includes the 24-hour rule (the same
  recipient, account and amount, whatever the key).
- **Not documented, built both ways:** the fields of a `request-send-money`
  reply (`requestId` or `id`; `transactionId` once approved, when given),
  and whether a completed invite fills `recipientId` (the worker finds the
  recipient by the invite's `contactEmail` when it doesn't).

## The payout provider (`payouts.ts`)

`mercuryPayouts`, the creator program's first `PayoutProvider`
(`@piggy/creators`' `provider.ts`), listed in `@piggy/connectors`'
`payoutProviders`:

- **Its declaration:** ACH in the US (`direct`, with a W-9), an
  international wire everywhere else (`approval`, into Mercury's approval
  queue, with a W-8BEN); a W-8BEN valid three years, a W-9 until something
  changes; the 1099-NEC for a W-9's holder at $2,000 a calendar year,
  filed in January; US dollars only.
- **Its account:** the client above in the contract's terms: Mercury's
  transaction statuses as `pending`, `sent` or `failed`; a request's
  `pendingApproval` as waiting and `approved` as approved, any other word
  as refused; dollars as whole cents.
- **A send's refusal** (`refusalOf`): a 409 is `reused` (the first answer is
  read back); any other 4xx but 429 is `final`; the rest are retried.

## The fake (`@piggy/connector-mercury/fake`)

An in-memory Mercury behind a `fetch`, for the database tests: the 409 and
the 24-hour 400, the approval queue, invites completed by hand, and a reply
lost after the work is done.
