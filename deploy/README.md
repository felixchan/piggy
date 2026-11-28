# Piggy's box: the runbook

Everything Piggy needs to live on one DigitalOcean droplet: no Docker,
Node 22 from NodeSource, Caddy from its apt repository, ufw open on 22, 80
and 443, a system user per app, hardened systemd units, one-file bundles,
and **the box never holds the repo**: the Mac builds and copies. The box may
be Piggy's own, or shared with another app's.

```
a browser (the owner)        an agent                   RevenueCat
      │  https://<piggy host>/…     │  …/mcp                │  …/api/hooks/revenuecat/<slug>
      ▼                              ▼                       ▼
   Caddy: HTTPS, compression; the console's files from /srv/piggy/console
      │  /api/* and /mcp
      ▼
   piggy-api: node /srv/piggy/api/server.mjs on 127.0.0.1:4311
   piggy-worker: node /srv/piggy/worker/worker.mjs (the runs, imports, schedules)
   piggy-portal: node /srv/piggy/portal/portal.mjs on 127.0.0.1:4312
      (the creators' portal, on each app's own go and creators hosts)
      │
      ▼
   Postgres 17 on localhost: the database `piggy`, the role `piggy`
      │  nightly, 03:30 UTC
      ▼
   piggy-backup: dump → restore check → age → the S3 bucket → heartbeat
```

| file | what it is |
| --- | --- |
| `provision.sh` | run as root on Ubuntu 24.04 LTS, once and safely again: the packages, Postgres, the user, the settings, the units, Piggy's Caddy site |
| `deploy.sh` | run on the Mac (`pnpm run deploy`): the gate, the bundles, the copy, the migrations, the restart, the health |
| `piggy-api.service`, `piggy-worker.service` | the api and the worker as the user `piggy`, hardened, 512 MB each |
| `piggy-portal.service` | the creators' portal, every project's go and creators hosts, 256 MB; never allowed to sign a draft agreement |
| `piggy-migrate.service` | the migrations, a oneshot deploy.sh starts, so the settings stay root-only |
| `piggy-backup.service`, `piggy-backup.timer` | the nightly backup, as `postgres`, at 03:30 UTC |
| `backup.sh` | the backup itself (installed to `/usr/local/lib/piggy/backup.sh`) |
| `piggy.caddy` | the site on `{$PIGGY_DOMAIN}`: `/api/*` and `/mcp` to the api, the console's files with the SPA fallback, its own access log; and the portal's hosts, `{$PIGGY_PORTAL_HOSTS}`, to the portal |
| `bundle.mjs` | esbuild, one file per entry: the bundles' builder (`pnpm build:box`) |
| `check/s3-standin.mjs` | a stand-in for S3 and the heartbeat, for checking the backup on the Mac |

No host name is written into any of them; it is a setting (`PIGGY_DOMAIN`).
The domain is the owner's to name, so this runbook writes `<piggy host>`.

**On the box:**

- `/srv/piggy/api` (`server.mjs`, `owner-create.mjs`), `/srv/piggy/worker`
  (`worker.mjs`), `/srv/piggy/console` (Vite's files), and
  `/srv/piggy/migrations` (`migrate.mjs` and the `migrations/` beside it),
  all owned by `piggy`;
- `/etc/piggy/piggy.env` and `/etc/piggy/backup.env`, root-only (mode 600),
  read by systemd before it drops to the unit's user;
- `/srv/piggy/portal` (`portal.mjs`, `portal.css`, and `files/`: each
  project's terms, agreements, rules, mark and fonts);
- `/etc/caddy/sites/piggy.caddy`, and `PIGGY_DOMAIN` and
  `PIGGY_PORTAL_HOSTS` in `/etc/caddy/piggy.env`. The portal's hosts need
  their DNS (an A record each to the droplet) before Caddy can get their
  certificates; they are the owner's.

## Sharing a box with another app

On a new box Piggy's `provision.sh` runs first: it installs what both use
(Node 22, Caddy, Postgres, ufw) and writes the root Caddyfile as one line,
`import /etc/caddy/sites/*.caddy`. The other app's provision then adds its
own site under `sites/` and never touches the root. `provision.sh` makes that root
only when the file is missing or is the caddy package's own default; if it
already imports the sites, it is left. **If it holds another site's block and
doesn't import the sites, provisioning stops before changing anything** and
says why. Each kit validates the whole config with every site's settings
loaded (each `/etc/caddy/*.env`), as the user `caddy`, since validating opens
each site's access log and a log made by root is one Caddy can't open.

Each app has its own user, its own settings file and its own units, under
systemd's sandbox and a memory cap. Postgres listens on localhost only.
The other app never sees Piggy's settings, and the other way round.

## What is the owner's to do, in order

Every command runs on the Mac, from the root of a checkout of `main`, unless
it says otherwise. `<ip>` is the droplet's address.

1. **Rent the droplet, or share one.** DigitalOcean → Create → Droplets:
   Ubuntu 24.04 (LTS) x64, Basic, **2 GB** (Postgres, Piggy and another app
   can share it), weekly backups on. Under *Authentication* choose *SSH Key*
   and add the Mac's public key (`cat ~/.ssh/id_ed25519.pub`). Note its
   address. On a shared box, nothing to rent: its split comes first (above).
2. **The DNS record for Piggy's host.** At the domain's DNS host, an `A`
   record for `<piggy host>` (and `AAAA` if the droplet has IPv6) to the
   droplet's address. Wait until `dig +short <piggy host>` prints it: Caddy
   asks Let's Encrypt for the certificate only once the name reaches the box.
3. **Provision it.**
   ```
   rsync -a deploy/ .env.example root@<ip>:/root/piggy-deploy/
   ssh root@<ip> PIGGY_DOMAIN=<piggy host> PIGGY_PORTAL_HOSTS="<go host>, <creators host>" \
     bash /root/piggy-deploy/provision.sh
   ```
   It installs what is missing, opens only 22, 80 and 443, turns on
   unattended security upgrades, makes Postgres 17 (localhost only) with the
   role and database `piggy`, the user `piggy` (who logs in with the same
   key as root, and may restart only its own services and start its
   migrations), the folders, `/etc/piggy/piggy.env`, the units and the
   timer, and Piggy's Caddy site. `piggy.env` is made once, from
   `.env.example`, with the box's own values: the database's password, a new
   `BETTER_AUTH_SECRET` and a new `PIGGY_SECRET_KEY`,
   `BETTER_AUTH_URL` and `PIGGY_PUBLIC_URL` as `https://<piggy host>`,
   `HOST=127.0.0.1`, `PORT=4311`, `PIGGY_FETCH=live` and
   `PIGGY_REQUIRE_TWO_FACTOR=true`; the example's test-only settings (the
   test databases, the smoke's port, the test owner) are left out. A second
   run leaves it as it is.
4. **The backup's settings.**
   - The key: `age-keygen -o piggy-backup.key` on the Mac. It prints the
     public key (`age1…`). Put the whole file in the password manager, then
     delete it from the Mac. **The private half never goes to the box.**
   - The bucket and its key: an S3 bucket of your own, and an IAM user
     that may only put objects in it. Their values are
     `PIGGY_BACKUP_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID` and
     `AWS_SECRET_ACCESS_KEY`, copied into the box's `backup.env` as they
     are. The bucket's lifecycle keeps
     each backup 90 days, and the key can't list, read or delete, so the box
     never prunes and a box broken into cannot erase its backups.
   - Optional: a heartbeat URL (a check at a service such as
     healthchecks.io, expecting one ping a day), so a silent night raises
     its alarm.
   ```
   ssh root@<ip> nano /etc/piggy/backup.env
   ssh root@<ip> 'systemctl start piggy-backup; journalctl -u piggy-backup -n 60 --no-pager'
   ```
   Fill `PIGGY_BACKUP_RECIPIENT` (the age public key), then the S3 values
   (`PIGGY_BACKUP_BUCKET`, `AWS_REGION`,
   `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`), and
   `PIGGY_BACKUP_HEARTBEAT`. The second line runs one backup now; its log
   lists every table with its row count, shows the upload (a wrong key stops
   the run there with S3's 403, and nothing is pinged), and ends
   `done: s3://<bucket>/piggy-<time>.dump.age`.
   It runs again every night at 03:30 UTC (`systemctl list-timers piggy-backup.timer`).
5. **Deploy.**
   ```
   PIGGY_HOST=piggy@<ip> PIGGY_DOMAIN=<piggy host> pnpm run deploy
   ```
   (`pnpm run deploy`, not `pnpm deploy`, which is pnpm's own command.) It
   runs `pnpm check`, builds the bundles (`pnpm build:box`), copies them,
   runs the migrations (`piggy-migrate`), restarts the api and the worker,
   asks `https://<piggy host>/api/health` until it answers `ok` with the
   migration count the bundle carries, and prints the commit and that count.
   It stops at the first failure, and the box keeps serving what it had. Run
   it again after every change.
6. **Make the owner.** Once, on the box, as `piggy`, with the box's settings
   (the same `owner:create`, bundled):
   ```
   ssh -t root@<ip> systemd-run --pty --wait --collect --uid=piggy --gid=piggy \
     -p EnvironmentFile=/etc/piggy/piggy.env /usr/bin/node /srv/piggy/api/owner-create.mjs
   ```
   It asks the email and the password (twelve or more characters).
7. **Sign in** at `https://<piggy host>`.
8. **Turn on two-factor.** Until it is on, the console shows only Settings
   and every other page answers "turn on two-factor first". Settings →
   Two-factor → Turn on: the password, then scan the QR code with the
   authenticator app, enter its code, and keep the ten backup codes in the
   password manager. From then on, sign-in asks for a code.
9. **Enter each connection's key again.** The box's `PIGGY_SECRET_KEY` is
   new, so no key sealed on the Mac opens there, and none travels: on the
   box's console, each project's Connections (App Store Connect, RevenueCat,
   Search Console), the key pasted again, and Check.
10. **Switch the RevenueCat webhook on.** `PIGGY_PUBLIC_URL` is set on the
    box, so the RevenueCat connection now offers its webhook: make its
    header there, and in RevenueCat's dashboard (Integrations → Webhooks) set
    the URL the console shows (`https://<piggy host>/api/hooks/revenuecat/<slug>`)
    and the `Authorization` header it gave, once.

Logs: `ssh root@<ip> journalctl -u piggy-api -f` (and `-u piggy-worker`,
`-u piggy-migrate`, `-u piggy-backup`), and
`/var/log/caddy/piggy.access.log` for every request at the door.

## The restore, by hand, once a quarter

Each night's dump is already restored on the box before it is sent; this
proves the copy in S3 opens with the key in the password manager.

1. Download the newest `piggy-<time>.dump.age` with the owner's own AWS sign-in
   (the box's key can't read the bucket). The names sort by time, so the
   newest is the last:
   ```
   aws s3api list-objects-v2 --profile <profile> --bucket <bucket> \
     --query 'sort_by(Contents, &Key)[-1].Key' --output text
   aws s3api get-object --profile <profile> --bucket <bucket> \
     --key piggy-<time>.dump.age piggy-<time>.dump.age
   ```
2. Put the key from the password manager into a file, decrypt, and delete
   the key file:
   ```
   age -d -i piggy-backup.key -o piggy.dump piggy-<time>.dump.age && rm piggy-backup.key
   ```
3. Restore into a scratch database on the Mac's local stack, and look:
   ```
   createdb -h 127.0.0.1 -p 55322 -U postgres piggy_restore_check
   pg_restore --no-owner --no-privileges -h 127.0.0.1 -p 55322 -U postgres -d piggy_restore_check piggy.dump
   psql -h 127.0.0.1 -p 55322 -U postgres -d piggy_restore_check -c 'select count(*) from project' -c 'select max(day) from fact'
   ```
4. Drop it, and delete the dump: `dropdb -h 127.0.0.1 -p 55322 -U postgres piggy_restore_check && rm piggy.dump piggy-<time>.dump.age`.

## Checking the kit on the Mac

Nothing here reaches a real box or a real service.

- `bash -n deploy/*.sh`, and `shellcheck deploy/*.sh` and
  `caddy validate --config deploy/piggy.caddy --adapter caddyfile` (with
  `PIGGY_DOMAIN` set) where they are installed.
- The bundles: `pnpm build:box`, then `node packages/db/dist/migrate.mjs`,
  `node apps/api/dist/server.mjs` and `node apps/worker/dist/worker.mjs`
  with a test database's `DATABASE_URL` and stand-in secrets in the
  environment; `curl http://127.0.0.1:<port>/api/health`.
- The deploy, into a folder standing for the box's root:
  `deploy/deploy.sh --into build/box` (the box's steps are printed, not run).
- The backup, on a test database, with the stand-in (any stand-in key; it
  never leaves the Mac):
  ```
  node deploy/check/s3-standin.mjs 4481 <folder>
  PGHOST=127.0.0.1 PGPORT=55322 PGUSER=postgres PGPASSWORD=postgres \
    PIGGY_BACKUP_DATABASE=piggy_test_<ns>_box PIGGY_RESTORE_DATABASE=piggy_test_<ns>_restore \
    PIGGY_BACKUP_RECIPIENT=<a test age public key> \
    PIGGY_BACKUP_BUCKET=piggy-backups AWS_REGION=us-east-2 \
    AWS_ACCESS_KEY_ID=<stand-in> AWS_SECRET_ACCESS_KEY=<stand-in> \
    PIGGY_S3_ENDPOINT=http://127.0.0.1:4481 \
    PIGGY_BACKUP_HEARTBEAT=http://127.0.0.1:4481/heartbeat deploy/backup.sh
  ```
  It lists every table with its row count; the stand-in logs the signed
  `PUT /piggy-backups/piggy-<time>.dump.age`, writes the object
  into `<folder>`, and logs the heartbeat.
