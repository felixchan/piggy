# Piggy

> _Autonomous distribution._

Piggy is a universal growth engine designed to acquire customers and grow revenue for products. It uses AI agents to research markets, create content and ads, run campaigns, measure performance, and continuously optimize strategies based on CAC, LTV, ROI, and retention. It is a self-running, self-improving system that compounds growth over time with minimal human intervention.

## What Piggy is today

Piggy is a console you run yourself. It has one owner, and it keeps
everything in your own Postgres database. You run it on your own computer
or on a small server. Piggy brings no AI model of its own. The AI agents
are ones you run, and they work Piggy through its MCP server. MCP, the
Model Context Protocol, is the standard way an AI agent calls the tools a
program offers. Each agent has its own key and its own limits. Anything
an agent does that has consequences waits until the owner approves it.
Sending a first email to a creator (a person who posts videos and stories)
is one example. Paying the month's creators is another.

The words CAC, LTV, ROI and retention in the opening are the measures of
growth. CAC, the customer acquisition cost, is what you spend to win one
paying customer. LTV, the lifetime value, is what one customer pays you
over the whole time they stay. ROI, the return on investment, is what you
earned from a spend divided by the spend. Retention is the share of
customers who keep paying. Piggy measures LTV and retention today. CAC and
ROI need the cost of ads, which Piggy does not record yet. "What works
today" below says exactly what is built.

## How it is put together

Piggy is built from four kinds of thing:

- **A tool** is one capability, such as searching the App Store for a
  term. A tool takes an input, does its work, and returns a result. A tool
  never needs a project.
- **A run** is one use of a tool. You start a run by hand, or a watch
  starts it. Piggy keeps every run with its input and its result, so you
  can repeat it and compare the two answers.
- **A watch** is a list of tool inputs on a schedule, such as forty terms
  in three countries every morning. Each time the watch fires, it starts
  one run for each input. Watches turn single runs into a record over time.
- **A project** is one app you are growing. It holds the app's countries,
  its App Store id, its competitors and the search terms you care about.
  Choosing a project fills in a tool's input from those details. A run made
  without a project can be filed into one later.

Three programs share the one database. The **api** answers the console and
the agents, and it also serves the console's pages. The **worker** does the
runs, the imports, the sending and the schedules. The **creators' portal**
is the website your creators and their audience see.

Piggy comes with a sample project called **Tidewise**, a made-up app that
shows tide times. The folders `seed/`, `playbooks/` and `portal/` hold its
files. Every page of the console can be tried on it.

## The features

### Research tools

The research tools read what the App Store and Google show to anyone. None
of them needs an account or a key. Piggy reads these services gently: every
request goes through one fetch that keeps to a pace each host allows, such
as twenty calls a minute to Apple's search. In the console, **Tools** lists
them. You choose a tool, fill in its input (a project fills it in for you),
and start a run. The run's page shows the result, and when the same input
was run before, it shows what changed since.

- **App Store search** searches the App Store for one term in one country
  and ranks the apps in Apple's order. It says how crowded the top ten is:
  how many of those apps have 1,000 or more ratings, and the median number
  of ratings. Compared with an earlier run, each app is marked as up, down,
  the same, new or gone.
- **App Store suggestions** lists what the App Store suggests as people
  type a term. The store builds its suggestions from what people type, the
  most common first, so a term that appears there is a term people search
  for. It can also ask for the term followed by each letter from a to z,
  27 questions in all, to find longer terms.
- **App listing** reads one app's store listing in one country: its name,
  seller, ratings, version, release notes, description and screenshots.
  Two runs of the same app give its growth between them: the ratings it
  gained, how its average rating moved, the versions it shipped, and the
  days between its updates.
- **App reviews** reads the reviews an app's store page shows in one
  country, about ten at a time. It picks out the complaints (the one- and
  two-star reviews), the wishes (sentences such as "I wish"), and the words
  that several reviews share. It never reads a reviewer's name.
- **Google suggestions** lists what Google suggests as people type a term,
  for one country and one language. A term that both Google and the App
  Store suggest is something people look for in both places. Google leans
  its answer toward where the request comes from, and Piggy keeps every
  suggestion as it came.
- **The keyword field** packs the App Store's hidden keyword field. That
  field holds up to 100 characters of search words that you give the store
  and nobody sees. The tool fills it from your terms in order of priority,
  skips words the name and subtitle already hold, and leaves out words the
  store's rules forbid. It then says which of your terms the whole listing
  can be found by. It reads nothing from outside.
- **Moments** finds the days worth a post in one country. It has its own
  section below.

**Watches** repeat runs on a schedule. A watch names a tool, its inputs,
and when it fires, written as a cron schedule (the standard five-field
line, such as `0 7 * * *` for 07:00 every day) in a time zone. On **Watches**
you make one, turn it on or off, and see its runs. The sample's watches are
seeded turned off, so nothing reaches the network until you switch one on.

### The term board

The term board puts each of a project's terms beside each of its countries
and reads the latest runs of the research tools for each pair. Each cell
shows the term's place in the App Store's suggestions, its place in
Google's, how crowded the store's search is, who ranks in the top three
(your competitors marked, and your own app's rank), and whether both
suggestion sources share the term. A cell older than seven days is marked
stale. Below the board, Piggy lists the new terms the suggestion runs
turned up, with the ones both sources suggest first, and you can add one
to the project. **Refresh** starts a run for every cell that has none or
whose run is over a day old. Before you press it, it says how many runs
that is and about how long they will take at each host's pace. The board
needs nothing beyond the research tools. You find it on a project's
**Terms** page.

### Listings

A listing is your app's App Store page held as data: its name, subtitle,
promotional text, description, keyword field, what's new, and the words
drawn on each screenshot. Each language and region of the page is one localization. Every
edit is saved as a new version, and a saved version never changes. A
version is a draft, submitted, live or retired, and only one is live at a
time.

Piggy checks each version against Apple's limits: the name is 2 to 30
characters, the subtitle 30, the promotional text 170, the description and
what's new 4,000 each, and the keyword field 100 bytes (100 plain
letters). It also flags words
the store forbids, a competitor's name, and the keyword field's own rules,
such as no space after a comma. A finding is a warning, so you can still
save the version. Piggy then scores the version against the term board:
for each of your terms, whether the listing can be found by it and which
words are missing, with the term's demand in each country beside it. On a
project's **Listing** page you edit versions, compare any two, mark one
live, and copy one out as plain text to paste into App Store Connect.
Marking a version live records it as a change (see Changes below).
Listings need nothing. Piggy does not push a listing into App Store
Connect.

### Links

A link is a tagged App Store link for one place that points to your app,
such as a web page, a video, a post or your site's button. Apple's
campaign links carry a campaign token, and App Store Connect counts the
page views and the first-time downloads that came through each token. On a
project's **Links** page you make a link by choosing its channel and
giving it a name. Piggy makes its token from those two (`video-uv-myth-1`),
keeps the token unique within the project, and never changes it, so a
renamed link keeps its counts. Each link shows its address with a Copy
button, its QR code, and its page views, downloads and the rate between
them over the last 7, 28 or 90 days. Apple shows a campaign's number only
once it reaches five, and Piggy shows nothing below that. A link is
archived and never deleted.

A link's address needs your app's App Store id and your account's provider
token, which comes from the App Store Connect connection. Until both are
there, the page says what is missing. The counts need the App Store
Connect importer.

### Moments

Moments are the days worth a post in a project's countries: public
holidays, awareness days, weeks and months (such as Skin Cancer Awareness
Month), and
the start of each season in that country's half of the world. Each moment
comes with the day its post should be ready, set by how far ahead a post
of its kind needs planning. You can add the project's own dates, such as a
launch, and choose which subjects of awareness days the project posts
about. A project's **Moments** page shows the next days and exports them as
an `.ics` calendar file, each moment and its "post by" day as all-day
events, for any calendar app. Moments need nothing. The holidays come from
the `date-holidays` package and the seasons are worked out by
`astronomy-engine`.

### Connections

A connection is one of your accounts that Piggy reads or acts through for a
project. Each kind of account has a connector: App Store Connect,
RevenueCat, Google Search Console, Mercury, Gmail and Amazon SES. On a
project's page, each connector is a card with its settings, its key, a
Check button and the steps to get the key from that service. Check makes
one cheap call with the key and records the answer: ok, or failing with
the reason. The console's home lists every failing connection.

Keys are sealed at rest. Piggy encrypts each one with AES-256-GCM under
your master key, `PIGGY_SECRET_KEY`, before it reaches the database. The
console never receives a key: once saved, the card says "Saved" and never
shows it again. Only the api and the worker open keys, and their logs
remove anything shaped like a secret.

### The ledger and its importers

The ledger is each project's record of what happened, from every source.
It holds two kinds of row. A **fact** is one number a source reports for
one day, such as the US page views on October 22. A **subscriber event** is
one thing that happened to one subscriber, such as a trial started or a
renewal, with no name or email attached. Importers fill the ledger. Once
a connection's check passes, its importer runs once a day at 06:30 in the
owner's time zone, and the project's **Imports** section has a **Run now**
button. Each import rewrites the last
few days it covers, so a number a source corrects later is corrected here
too.

- **App Store Connect** brings Apple's own numbers through its Analytics
  Reports: impressions, product page views, first-time downloads and
  redownloads, sessions, active devices, deletions and proceeds, by
  country and by source, and the page views and downloads of each campaign
  token. With the account's vendor number (the number Apple gives your
  account for its sales reports) it also reads how often each
  creator's offer code was redeemed. It needs an App Store Connect API key.
  Apple only starts these reports for an Admin key, so the connector's help
  explains making the first request with one.
- **RevenueCat** brings what people pay. Each day it reads RevenueCat's
  charts (active subscriptions and trials, recurring revenue, new trials
  and new subscribers, churn, refunds) and walks every customer's
  transactions. It can also take RevenueCat's **webhook**: RevenueCat sends
  each event to Piggy as it happens, which gives the ledger the trials,
  cancellations, refunds and expiries the daily walk cannot see. Piggy
  makes the secret header RevenueCat must send and shows it to you once,
  and it can also check RevenueCat's signature. A webhook needs Piggy to
  have a public address (`PIGGY_PUBLIC_URL`). It needs a RevenueCat secret
  key with read-only permissions.
- **Search Console** brings how Google shows your site: impressions,
  clicks and average position for each page and each search query, by day
  and country. It reads through a Google service account that you add as a
  user of your Search Console property.

### Numbers

A project's **Numbers** page is one window of the ledger: the last 7, 28 or
90 complete days, or any two dates. Its sections, in order:

- **Freshness:** each source's latest import, and the days in the window it
  has nothing for.
- **The funnel:** impressions, then product page views, then downloads,
  then trials started, then paid subscribers, each with its rate from the
  step before.
- **Subscriptions** at the window's end: active subscribers and trials;
  MRR, the monthly recurring revenue; churn, the share of last month's
  paying subscribers who stopped; ARPU, the average revenue per paying
  subscriber; and an estimate of LTV.
- **Any metric over time:** one line chart of any number in the ledger, by
  day, week or month, split by a dimension such as country.
- **Cohorts:** a cohort is the group of subscribers who started in the same
  week or month. For each cohort, Piggy shows how many converted from trial
  to paid, the share still paying in each later period, and the revenue
  per member so far.
- **Campaigns:** each link's page views and downloads.

Every number has its definition beside it, in one plain sentence. Every
rate shows the two counts it was made from, and it is marked "too few"
when it rests on fewer than 30. When no source can see a number, Piggy
says "Not connected" or "No data" and never shows it as zero. Test
purchases from the stores' sandboxes are left out unless you switch them
on. Numbers needs the importers above, and each empty section names the
connection that would fill it.

### Changes

A change is anything done that could move the numbers: a new listing
version, a new price, a release, a campaign, a creator's post. Each
change has a day, a kind, a title and a note. You add one by hand on a project's
**Changes** page, a listing version records one when it goes live, and an
agent can propose one. Changes are marked on the Numbers chart.

You can ask a question of a change. A question picks one of the funnel's
rates, a number of days before and after the change, a few settling days
to leave out, and optionally one country or campaign. Piggy compares the
rate before with the rate after and answers **higher**, **lower** or
**can't tell yet**. It answers higher or lower only when the 95% interval of
the difference lies wholly on one side of zero, and it says can't tell yet
while either side has under 30 or the after side is still filling. Each
answer lists the other changes inside the same days and repeats that a
before-and-after comparison is weaker evidence than a controlled test.
Changes need the importers that feed the rate you ask about.

### The creator program

The creator program pays creators (people who post videos and stories) a
share of what the subscribers they bring in pay. A project's **Creators**
page lists them, and each creator has a page of their own.

- **Creators and their stages.** A creator has their channels (TikTok,
  Instagram, YouTube, X, others) with followers and engagement. Each moves
  through stages: Candidate, Contacted, Replied, Agreed, Active, and then
  Paused or Ended. Declined, Opted out and Not a fit close a creator at any
  open stage. Piggy refuses a move the table does not allow.
- **Deals.** A deal is the creator's numbers: their share of each payment,
  the window of months it lasts, the free period their audience gets, and
  an optional guaranteed fee. An agent proposes a deal, held to the
  program's menu, and it waits for the owner on **Waiting on you**, the
  console's list of everything that needs the owner's approval. The
  owner can change the numbers when approving.
- **The offer and each creator's code.** On iOS, the program has one App
  Store offer code, a free period of up to 90 days on one subscription.
  Each creator has a custom code inside it: their word, such as MAYA, which
  they choose on the portal after signing. A word is never used twice.
  Piggy makes the offer and the codes through App Store Connect, and it
  switches a code off when its deal ends. On Android, the creator's word is
  typed in the app, which buys through a Google Play offer.
- **Attribution** decides which creator brought each subscriber. Apple
  names only the program's one offer on a purchase, so the app records the
  creator's word in RevenueCat, and Piggy reads the creator from that word.
  Apple's count of each code's redemptions is the check on it. Once set, it
  never changes. `docs/creator-app-contract.md` says what the app must do.
- **Earnings.** Each payment a subscriber makes inside the window earns
  the creator their share of its proceeds (what the store paid after its
  cut and tax), in whole cents. A refund takes its share back. Each line
  waits a number of hold days before it can be paid, which covers the
  stores' payment delay and most refunds.
- **Posts.** Each post a creator makes is recorded and checked for its
  paid-partnership disclosure and for claims the project's playbook (its
  written rules for agents, described under the MCP door) forbids.
- **Holds** stop money for a reason the owner can see: a post missing its
  disclosure, no tax form on file with the payout provider, or more
  subscribers than Apple counted redemptions of the creator's code.

The program's settings (its share, window, free period, fee menu, hold,
payday, minimum payout, countries and more) are on the project's
**Program** page, each with one line saying what it does. The program
needs an App Store Connect key with the App Manager or Admin role for the
offer and codes, RevenueCat for attribution and earnings, and a payout
provider to pay.

### Payouts

Piggy pays creators through a payout provider. Mercury is the one built
today. Piggy never holds a bank account number or a tax id. The creator
gives those to the provider directly, through the provider's own invite.

On the program's payday each month, the worker sums each creator's lines
that are ready to pay. A balance under the minimum, a negative one, or a
held one carries to a later month. The worker also checks the ledger's
proceeds against what the stores paid into the provider's account. The
month's batch then waits for the owner on Waiting on you, and approving it
needs a note when the check is off. Once approved, each payout goes through
Mercury: ACH (the US bank-to-bank transfer) in the US, and an
international wire elsewhere, which waits in
Mercury's own approval queue. Each payout's statement is emailed to the
creator in the app's name and shown on their portal. A project's
**Payouts** page shows the batches, the check, and each creator's year so
far. In the month the provider files its year-end form (for Mercury, the
1099-NEC, for creators paid $2,000 or more in a calendar year), the page
lists who it covers.

Payouts need a Mercury connection (its sandbox by default) and Amazon SES
for the emails. Mercury pays in US dollars only.

### The creators' portal

The portal is a separate small website on your app's own domain, in your
app's name and look. It works with scripts turned off. It has two hosts:

- **The code page** (`go.example.com/maya`) shows a creator's name, the
  offer, the word in plain text and the offer's terms. Its one button
  depends on the phone: an iPhone opens Apple's redeem screen with the code,
  an Android phone opens Google Play with the creator in the install
  referrer, and a computer shows a QR code of the page. The app can ask the
  portal whether a word is live.
- **The creators' site** (`creators.example.com`) is where a creator signs
  in, by a link sent to their email. A first visit comes from an
  invitation. The creator reads and signs the agreement, filled in with
  their deal's numbers, chooses their word, and sets up payouts with the
  provider, including their tax form. Their home shows their code page and
  QR code, the money they have earned, their statements and the rules.

Each project's terms, agreement, rules, mark, theme and fonts are files in
`portal/<project>/`. The portal needs the two hosts in your domain's DNS,
and Amazon SES to send its sign-in emails.

### Outreach

Outreach is how agents write to creators. Each project has its own mailbox,
a Gmail account on a Google Workspace domain. Agents write the messages,
and Piggy decides whether and when each one goes. The console has no Send
button.

- **The send rules** run in order, and the first that fails refuses the
  message with its reason. The address must be one the creator published
  for business, the creator must live in one of the program's countries
  and be at an open stage, the address must not be suppressed, and the mailbox must be
  healthy. A day cap limits the messages a mailbox sends, and a new
  mailbox ramps up over its first days. Messages go only inside a sending
  window in the recipient's own time, weekdays 9 to 5 by default.
- **Every message** gets a first line saying it comes from the app's AI
  assistant, and a footer with the signature, who is paying for it, a
  postal address, and a way to stop. Piggy also adds one-click unsubscribe
  headers.
- **Pitches waiting for the owner.** A pitch is the first email to a
  creator, asking whether they would like to join the program. While the program's "pitches to
  review" count is above zero, each first pitch waits on Waiting on you, and
  each one you approve counts it down. Follow-ups and replies never wait.
- **Replies.** The worker reads the mailbox every five minutes. A STOP, an
  unsubscribe, a bounce or a spam complaint suppresses the address, and a
  complaint also pauses the mailbox. Any other reply moves the creator to
  Replied and gives an agent a task to answer it. A thread with no reply
  gets a follow-up task after the program's wait, up to a set number.
- **Unsubscribe.** The link in each footer opens a page with one button.
  Opening the page changes nothing, so a mail scanner cannot unsubscribe
  anyone. The suppression list keeps only a hash of each address.

A project's **Outreach** page shows today's sends against the cap, the
mailbox's health, the queue with when each message goes, and the threads.
Outreach needs a Gmail connection with a postal address for the footer.

### The MCP door for agents

Agents work Piggy through its MCP server at `/mcp`. On **Agents** you make
an agent: a name, its scopes, the projects it may see, and its daily caps.
Piggy shows its key once and keeps only a hash of it. The agent sends the
key with every call. You can replace a key or revoke an agent at any time.

- **Scopes** say what an agent may do: read, research (start runs),
  propose, tasks, creators and outreach. The agent sees only the tools its
  scopes open.
- **Daily caps** limit how many runs, proposals, creators, posts and
  messages an agent makes in a day (50 runs and 20 proposals by default).
  Each cap resets at midnight UTC.
- **Every write is logged** with its input and its result, in the agent's
  action log. A retried write with the same key gets the first answer, so
  nothing happens twice. Reads are counted by day.
- **Proposals.** Recording a change, making a deal, sending a pitch and
  paying the month's creators are proposals. Each waits on **Waiting on
  you**, first in the sidebar with its count, for up to 14 days. You approve
  or decline it with an optional note.
- **Tasks** are work left for agents. You write one on **Tasks**, and Piggy
  makes others itself: check a post, answer a reply, follow up, renew a tax
  form, send an invitation.
- **The playbook**, the files in `playbooks/<project>/`, is what agents read
  before writing to a creator. Piggy serves it to them read-only.

The door's address is `PIGGY_PUBLIC_URL` followed by `/mcp`, or the
console's own address when that is unset. The Agents page shows it beside
each new key.

### The owner's account

The console has exactly one owner. You make the owner in the terminal with
`pnpm owner:create`, which asks for an email and a password of twelve or
more characters. Nobody can sign up through the website. On **Settings**
you can turn on two-factor sign-in with any authenticator app, which also
gives ten backup codes, and choose a light or dark theme. On a server, set
`PIGGY_REQUIRE_TWO_FACTOR=true`, and the console then shows nothing but
Settings until two-factor is on.

### Settings that shape it all

- **A project's currency.** Each project's money (its ledger's amounts, its
  creators' earnings and their payouts) is in one currency, an ISO 4217
  code set on the project's page. It is US dollars unless you set it. A
  creator program needs a currency with cents, and the payout provider must
  pay in it.
- **The owner's time zone,** `PIGGY_TIMEZONE`, names the zone the daily
  imports and the creators' schedules run in, and the zone the payday, a
  batch's month and a payout's year are counted in. It is an IANA name,
  such as America/Chicago, and it is UTC unless you set it.

`.env.example` lists every other setting, each with a line on what it does.

## Quickstart

You need Node 22, pnpm 12 (`corepack enable` reads the version from
`package.json`), Docker, Git and OpenSSL.

```sh
git clone https://github.com/felixchan/piggy.git
cd piggy
pnpm install
cp .env.example .env.local
echo "BETTER_AUTH_SECRET=$(openssl rand -base64 32)" >> .env.local
echo "PIGGY_SECRET_KEY=$(openssl rand -base64 32)" >> .env.local
docker compose up -d --wait
pnpm db:migrate
pnpm db:seed
pnpm owner:create
pnpm start
```

Step by step: the first three lines fetch the code and its dependencies.
The next three make your settings file, `.env.local`, and add two random
secrets, one for sign-in sessions and one that seals your keys. `docker
compose` starts Postgres. `pnpm db:migrate` makes the tables, and `pnpm
db:seed` adds the Tidewise sample with its watches turned off.

`pnpm owner:create` asks for the owner's email and a password of twelve or
more characters. `pnpm start` builds the console and runs the api, the
worker and the portal. Open <http://127.0.0.1:4310> and sign in as the
owner. The Tidewise sample is seeded, its watches off.

Every variable the apps and their scripts read is in `.env.example`, each
with a line on what it does; the server kit's own settings are in
`deploy/README.md`. Two more you may want:

- `PIGGY_FETCH=fixtures` makes the tools answer from their recordings, with
  no network call.
- `pnpm dev` runs the same apps with reloading, the console on 4310, the
  api on 4311 and the portal on 4312.

If you already use the Supabase CLI, `pnpm stack:up` stands in for
`docker compose up -d`, on the same port. To run Piggy on a server, see
`deploy/README.md`.

## Running it on a server

`deploy/` is the kit for running Piggy on one Ubuntu 24.04 server without
Docker. `provision.sh` sets the server up once: Postgres, Node, Caddy for
HTTPS, a firewall, and a hardened service for each of the api, the worker
and the portal. `pnpm run deploy`, run on your own computer, runs the
checks, builds each program into one file, copies them over, applies the
migrations, restarts the services and checks their health. The server never
holds the code itself. A nightly backup dumps the database, checks that the
dump restores, encrypts it and sends it to an S3 bucket. `deploy/README.md`
is the runbook, with every setting.

## The packages

| Path | Package | What it holds |
| --- | --- | --- |
| `apps/api` | `@piggy/api` | The HTTP api (Hono), the MCP door at `/mcp`, the webhooks, and the built console beside them |
| `apps/console` | `@piggy/console` | The owner's console: Vite, React and TanStack Router, built from `@piggy/ui` |
| `apps/worker` | `@piggy/worker` | The runs, imports, payouts, outreach and schedules (pg-boss) |
| `apps/portal` | `@piggy/portal` | The creators' portal, server-rendered, on each project's own hosts |
| `packages/core` | `@piggy/core` | The kernel, pure: the contracts of tools, runs, watches, projects, connectors and importers, the ledger they fill, metrics, changes, themes and two-factor |
| `packages/db` | `@piggy/db` | Everything that touches Postgres: the Drizzle schema, migrations and queries |
| `packages/registry` | `@piggy/registry` | The one list of tools |
| `packages/tools/*` | `@piggy/tool-*` | One package per tool, with its recordings |
| `packages/connectors/*` | `@piggy/connector-*`, `@piggy/connectors` | One package per connected account, and their one list |
| `packages/importers/*` | `@piggy/importer-*`, `@piggy/importers` | How each connector's source reaches the ledger, and their one list |
| `packages/imports` | `@piggy/imports` | The machinery of importing: the one way rows reach the ledger |
| `packages/connections` | `@piggy/connections` | A project's connections, and the one place a secret is sealed or opened |
| `packages/secrets` | `@piggy/secrets` | The keys, sealing and signing (Node crypto) |
| `packages/fetch` | `@piggy/fetch` | The gentle fetch: per-host rates, its user agent, and recorded replies |
| `packages/metrics` | `@piggy/metrics` | The arithmetic over the ledger |
| `packages/board` | `@piggy/board` | The term board |
| `packages/suggestions` | `@piggy/suggestions` | The shared shape and analysis of the suggestion tools |
| `packages/listing` | `@piggy/listing` | The store listing as data, its limits and its score |
| `packages/links` | `@piggy/links` | Links, their tags and their QR codes |
| `packages/creators` | `@piggy/creators` | The creator program, its payouts and its portal |
| `packages/earnings` | `@piggy/earnings` | The creator program's money arithmetic |
| `packages/outreach` | `@piggy/outreach` | The outbox's rules and the sorting of replies |
| `packages/mail` | `@piggy/mail` | The email the app sends its creators |
| `packages/door` | `@piggy/door` | The agents' scopes and daily caps |
| `packages/ledger-sample` | `@piggy/ledger-sample` | A plausible ledger for the sample, for tests and pictures |
| `packages/ui` | `@piggy/ui` | The look: components and the tokens |

`deploy/` is the kit for one Ubuntu server, with no Docker, and its
runbook. `docs/` holds the contracts an app keeps with Piggy.

## What works today

Everything above is built and tested. It has not yet been used on a real
app's data.

- **Tested.** `pnpm check` runs the typecheck, the lint and every unit test.
  `pnpm check:full` adds the database tests and an end-to-end test that
  drives the Tidewise sample through the console with recorded replies.
- **Recorded from the live services.** The App Store and Google tools'
  replies were recorded once from the public pages and endpoints they read.
- **Never run on real data.** The App Store Connect, RevenueCat and Search
  Console importers, the Mercury payouts, the Amazon SES and Gmail email,
  and Apple's offer codes have only met recordings written from each
  service's documentation. None has been used with a real account.
- **iOS first.** The research tools, the listing, the links and the offer
  codes are the App Store's. Android's part is smaller: the portal sends an
  Android phone to Google Play with the creator in the referrer, and
  RevenueCat attributes a creator's subscribers on either platform.
- **One owner.** The console has exactly one owner account.

**Designed and not built yet:**

- **Ads and paid campaigns.** Piggy does not buy or run ads, and it
  records no ad spend.
- **CAC and payback.** With no spend recorded, Piggy cannot work out what a
  customer costs to win, or payback, the time a customer's payments take to
  cover that cost. ROI waits on the same spend.
- **The loops that propose and test changes on their own.** Today an agent
  can propose a change and ask about it, and the owner approves each one.
  Agents that choose, launch and judge changes by themselves, round after
  round, are not built.

## Contributing, security, licence and notices

- **Contributing:** `CONTRIBUTING.md` explains the setup, the checks, and
  how to add a tool, a connector or an importer. `AGENTS.md` holds the
  working rules for coding agents and people alike.
- **Security:** report a vulnerability privately, as `SECURITY.md` says.
- **Licence:** MIT, in `LICENSE`.
- **Notices:** `NOTICE.md` holds the attributions of the work Piggy ships
  or builds in, including the Geist fonts and the holiday data, and what
  the recorded test data is.
