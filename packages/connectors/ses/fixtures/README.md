# SES recordings: shaped from AWS's SESv2 API reference, not yet recorded

Nothing here was read live: every reply is written by hand
from AWS's SESv2 API reference (`SendEmail`, `GetEmailIdentity`, and the
`restJson1` error shape) as it stood on 2026-10-31. The paths,
the field names (`MessageId`, `VerifiedForSendingStatus`,
`VerificationStatus`, `DkimAttributes`, `MailFromAttributes`), the
`x-amzn-ErrorType` header and the error types (`MessageRejected`,
`AccessDeniedException`) are AWS's; the ids, tokens, account and times are
made up. The rehearsal's first calls replace each with a real recording.

- `email-sent.json`: `POST /v2/email/outbound-emails`, accepted.
- `identity-verified.json`: `GET /v2/email/identities/example.com`, the
  domain verified for sending.
- `identity-unverified.json`: the same, its DKIM records not yet found.
- `error-rejected.json`: a 400 `MessageRejected` for a send (its words
  under `message`, as SESv2 writes them).
- `error-forbidden.json`: a 403 `AccessDeniedException` for a key that may
  not read the identity (its words under `Message`, as IAM's refusals are).
