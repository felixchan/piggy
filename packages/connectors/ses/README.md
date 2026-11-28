# @piggy/connector-ses

Kind `ses`, a `service`: the app's own email to its creators, through
Amazon SES, from the app's domain and never the outreach domain. **Shaped from AWS's SESv2 API reference, not yet recorded**: the
rehearsal's first calls replace the recordings (`fixtures/README.md`,
`SES_RECORDED`).

- **Settings:** `from` (the address on the app's own domain, for Tidewise
  `hello@example.com`), `region` (`us-east-2` by default).
- **Secret:** `accessKeyId` and `secretAccessKey`, an IAM user's access
  key with only sending rights on the app's domain (and reading its
  identity, for the check). Never the account's own.
- **Signing:** every call is signed with AWS Signature V4 by
  [`aws4fetch`](https://github.com/mhart/aws4fetch)'s `AwsClient.sign()`
  (service `ses`, the settings' region), then sent through the fetch it is
  given: the gentle fetch live, the recordings in tests. Never
  `aws4fetch`'s own fetch, and never the AWS SDK.
- **Check:** SESv2 `GetEmailIdentity`, `GET
  https://email.<region>.amazonaws.com/v2/email/identities/<the from
  address's domain>`. Verified for sending passes; not yet verified fails
  as `missing`; any other answer fails by its status. The one call proves
  the key, the region and the domain.
- **Sending** (`client.ts`): SESv2 `SendEmail`, `POST
  /v2/email/outbound-emails`, with `FromEmailAddress` (the app's name and
  the settings' address), `Destination.ToAddresses` and `Content.Simple`
  (subject, text and HTML, each UTF-8). It answers `messageId`. A refusal
  is `SesRefused` with AWS's error type (`x-amzn-ErrorType`, or the body's
  `__type`); a body of another shape is `SesResponseError`.
- **Help:** the SES console's identities (the domain verified, with its
  DKIM records in the domain's DNS, which are the owner's), the IAM user's
  access key, and the from address.
- **`./fake`:** a fake SESv2 behind a `fetch` for the database tests: it
  keeps every email it accepted, refuses a request not signed by its key,
  answers each domain it holds as verified or not, rejects an address it is
  told to, and can lose a reply.

The worker's `emails.send` is the only code that sends: each email is
queued once under its key, moved to `sending` before SES is asked, and a
lost reply fails it rather than sending it twice. Bounces and complaints
are SES's own for now: it suppresses hard bounces at the account level.
