# @piggy/connector-gmail

Kind `gmail`: the outreach mailbox, a person's Workspace account on the
outreach domain. One per project, like every connection. Piggy writes from it and reads it; it never modifies or
deletes a message.

- **Settings:** the mailbox's `address`, the sender's `displayName`, and
  the footer's `signature`, `payer` and `postalAddress` (a street address,
  a USPS PO box or a private mailbox at a USPS-registered mail agency).
- **Secret:** the desktop OAuth client's `clientId` and `clientSecret`, and
  the `refreshToken` of the one consent (`gmail.send`, `gmail.readonly`).
- **The token:** `grantToken` posts `grant_type=refresh_token` to
  `https://oauth2.googleapis.com/token`: the one way Piggy gets an access
  token, for the check and the outbox alike.
- **Check:** the token, then `GET …/gmail/v1/users/me/profile`. The address
  it answers must be the settings' (else `forbidden`).
- **The mailbox** (`mailboxOf`): what the worker calls. `send` (an RFC 2822
  message, sent as base64url `raw`, with `threadId` for a thread's later
  messages), `history` (every page since a history id, `expired` on
  Google's 404), `lastDay` (`messages.list`, `q=newer_than:1d`), `message`
  (`format=full`, read by `readMessage`: sender, subject, Message-IDs it
  refers to, including those of a message a bounce or abuse report
  carries, its own plain text, and its report type). A refusal is
  `GmailRefused` with Gmail's own words.
- **Recordings:** a quiet mailbox for `PIGGY_FETCH=fixtures`, written by
  hand in the shapes of Google's documentation (no Workspace exists yet):
  the check passes for `outreach@example.com`, a send is taken, and nothing
  comes back.
