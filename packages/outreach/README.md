# @piggy/outreach

The outbox's pure part: what Piggy does to an agent's message before it
goes, and what it does with one that comes back. No database, no network;
the api and the worker gather the facts and call it.

- **The record** (`outreach.ts`): threads' and messages' statuses, the
  message kinds (`pitch` · `follow_up` · `reply`), the suppression reasons
  (each with the stage its creator moves to, and whether it pauses the
  mailbox), the reply classes an agent sorts with, and `OutreachDraft`,
  what `outreach.send` takes. The program's sending settings
  (`outreachDailyCap`, `outreachRamp`, `outreachWindow`, `followUpDays`,
  `maxFollowUps`, `outreachLinkHosts`) are rows of `@piggy/creators`'
  `programSettings`.
- **The message** (`compose.ts`): `composeBody` puts Piggy's first line
  first ("I'm <project>'s AI assistant, not a person.", an agent's own copy
  removed), the agent's text, then the footer: the signature, "A commercial
  message from <payer>", the postal address and "Reply STOP, or
  unsubscribe: <link>". A link in the text to a host the program doesn't
  allow (`outreachLinkHosts`, subdomains included) refuses it.
- **The headers** (`raw.ts`): `renderMessage` writes RFC 2822 with From,
  To, Subject, Date, Message-ID, In-Reply-To and References for a thread's
  later messages, `List-Unsubscribe` (the https link, then the mailto) and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, plain UTF-8 text,
  base64. `base64Url` is Gmail's `raw`.
- **The send rules** (`send-rules.ts`): a registry run in order, the first
  failure refusing with its sentence: `published_address`, `country`,
  `not_suppressed`, `stage`, `thread`, `follow_ups`, `unsubscribe`, `cap`,
  `mailbox`. The standing ones (`not_suppressed`, `stage`, `mailbox`) run
  again when a message is due: the first two fail it, the last keeps it
  waiting.
- **The window** (`window.ts`): the recipient's zone from their country
  (`us` America/Chicago, `au` Australia/Sydney, `nz` Pacific/Auckland, `us`
  for any other), and `nextWindow`, daylight saving included.
- **The ramp** (`ramp.ts`): the day's cap from the days since the
  mailbox's first send, under the program's day cap; days counted in UTC.
- **The reply rules** (`reply-rules.ts`): `unsubscribed` (the mailto),
  `stopped` (a phrase of `stopPhrases` in a reply's first three lines of
  its own, whole words, any case), `bounced` and `complained`; the first
  that matches is the suppression.
