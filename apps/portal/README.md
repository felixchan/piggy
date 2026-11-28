# @piggy/portal

The creators' portal: everything a creator and their audience
see, under the app's name and in its look, never Piggy's. One server for
every project, chosen by the request's host (the program's `go_host` and
`creators_host`); any other host is a plain 404. Server-rendered with
Hono's JSX, and no script: every page works with scripts off. It reads the
database through `@piggy/db`'s queries, as the api does, never the api
over HTTP.

- `pnpm dev` runs it on 4312 beside the console and the api; `pnpm start`
  too (`PIGGY_PORTAL_PORT`). On the box it is `piggy-portal`, behind
  Caddy, which passes the host through.
- On the Mac, a project's hosts are loopback ones (`localhost:<port>` for
  the code pages, `127.0.0.1:<port>` for the creators), reached over plain
  HTTP; every other host over HTTPS (`@piggy/creators`' `portalOrigin`).

## The go host (`go.example.com`)

| Path | What |
|---|---|
| `/<word>` | A creator's code page: their name, the offer, one button by the phone (`device.ts`), the word in plain text, Apple's terms (`terms.ts`). An iPhone or iPad is sent to Apple's redeem screen with the creator's word, their custom code inside the program's one offer (`links.ts`); an Android phone to Google Play with the word in the install referrer; a computer gets a QR code of the page |
| `/terms` | The offer's full terms, from `portal/<slug>/terms.md` |
| `/api/word/:word` | The app's check: `{ live: true, offerTag }` while the creator's code is active, or `{ live: false }`, thirty a network an hour (`limits.ts`, `docs/creator-app-contract.md`) |

## The creators' host (`creators.example.com`)

| Path | What |
|---|---|
| `/i/:token` | An invitation: the sign-in page for the creator it names, their address shown in part |
| `/sign-in` | A link by email, to an address with a deal here; the same words whether or not it is one |
| `/auth/*` | The creators' own Better Auth (`auth.ts`): its magic link, its tables, its cookie, never the owner's |
| `/agreement` | The agreement (`portal/<slug>/agreements/<version>.md`), the deal's numbers filled in (`agreement.ts`); a draft can't be signed unless `PIGGY_ALLOW_DRAFT_AGREEMENT=true` |
| `/` | Home: the code page and QR, the money, statements, the payouts' set-up and tax form, and the rules |
| `POST /payouts/bank` | Change bank details: a fresh invite to the program's payout provider, shown here, never emailed by it |
| `/statements/:id` | One statement |

## The look

`portal.css` is the theme's variables and nothing raw. The theme is the
project's row (core's `Theme`, read by the seed from
`portal/<slug>/theme.css`); a project with none is drawn in the browser's
own colours. The mark, the terms, the agreements, the rules and the fonts
are files in `portal/<slug>/`, and a change to any is a commit.
