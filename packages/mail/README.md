# @piggy/mail

The app's email to its creators, pure: each kind a template
of plain blocks (`templates`), rendered as plain text first and the same
blocks as HTML in the project's theme (`render`). Email clients read no CSS
variables, so the theme's values go inline; the code names only tokens.

| Kind | Sent when |
|---|---|
| `sign_in` | A creator asks for a sign-in link on the creators' host |
| `statement` | A payout is sent (`statement.sent_at`) |
| `payout_failed` | A payout fails, or is reversed after it was sent |
| `invitation` | the owner asks for it from the creator's page; the agents send it in the thread otherwise |

The kinds and an email's life are `emails.ts`: `emailKinds` (the table
above), `emailStatuses` (`queued`, `sending`, then `sent` or `failed`; a
`sending` one whose reply was lost fails, so no email goes twice) and
`emailKey`, one email per key, ever.

Every email is in the app's name and never Piggy's. Queuing and sending
are the db's `emails` and the worker's `emails.send`.
