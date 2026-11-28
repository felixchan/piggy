#!/usr/bin/env bash
# Piggy's deploy, run on the Mac. Deploying is a command,
# never a push. In order, stopping at the first failure, so the
# box keeps serving what it had:
#   1. `pnpm check`;
#   2. `pnpm build:box`: the api, the worker, the portal and the migrations
#      as one file each, and the console's files;
#   3. the files copied to /srv/piggy/{api,worker,portal,console,migrations};
#   4. the migrations run on the box (piggy-migrate);
#   5. piggy-api, piggy-worker and piggy-portal restarted;
#   6. /api/health asked over HTTPS until it answers ok, with the migration
#      count this bundle carries;
#   7. what is deployed: the commit, and the migration count.
#
#   PIGGY_HOST=piggy@203.0.113.7 PIGGY_DOMAIN=<piggy host> deploy/deploy.sh
#   deploy/deploy.sh --into <folder>
#
# PIGGY_HOST is the ssh target, as the user `piggy` provision.sh made.
# PIGGY_DOMAIN is the host the health is asked on. `--into <folder>` deploys
# into a local folder that stands for the box's root, and prints the box's
# steps rather than running them. `pnpm run deploy` runs this (`pnpm deploy`
# alone is pnpm's own command).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

say() { printf '\n== %s\n' "$*"; }

INTO=""
case "${1:-}" in
  --into)
    INTO="${2:?--into takes a folder, standing for the root of the box}"
    mkdir -p "$INTO"
    INTO="$(cd "$INTO" && pwd)"
    ;;
  "") ;;
  *) echo "usage: deploy/deploy.sh [--into <folder>]" >&2; exit 1 ;;
esac

# The two ways to reach the box: over ssh, or a folder standing for its root.
if [ -n "$INTO" ]; then
  TARGET="${INTO} (a folder standing for the box)"
  copy() { mkdir -p "${INTO}$2"; rsync -a --delete "$1" "${INTO}$2/"; }
  on_box() { printf '  on the box, would run: %s\n' "$*"; }
  health() { printf '  would ask: curl -fsS https://<piggy host>/api/health, until {"ok":true,"migrations":%s}\n' "$1"; }
else
  : "${PIGGY_HOST:?set PIGGY_HOST, the ssh target: piggy@<the droplet address>}"
  : "${PIGGY_DOMAIN:?set PIGGY_DOMAIN, the host: <piggy host>}"
  TARGET="$PIGGY_HOST"
  copy() { rsync -az --delete "$1" "${PIGGY_HOST}:$2/"; }
  on_box() { ssh "$PIGGY_HOST" "$@"; }
  health() {
    local answer
    # The restart takes a moment; curl asks again rather than the script waiting blind.
    answer="$(curl -fsS --retry 15 --retry-delay 2 --retry-all-errors --max-time 10 "https://${PIGGY_DOMAIN}/api/health")"
    echo "  ${answer}"
    node -e '
      const { ok, migrations } = JSON.parse(process.argv[1]);
      if (ok !== true || migrations !== Number(process.argv[2])) {
        console.error(`!! the box answers ${migrations} migrations, the bundle carries ${process.argv[2]}`);
        process.exit(1);
      }
    ' "$answer" "$1"
  }
fi

say "1 · the gate: pnpm check"
pnpm check

say "2 · the bundles: pnpm build:box"
pnpm build:box
for file in apps/api/dist/server.mjs apps/api/dist/owner-create.mjs apps/worker/dist/worker.mjs \
  apps/portal/dist/portal.mjs apps/portal/dist/portal.css \
  packages/db/dist/migrate.mjs packages/db/dist/migrations/meta/_journal.json apps/console/dist/index.html; do
  [ -s "$file" ] || { echo "no ${file}" >&2; exit 1; }
done
MIGRATIONS="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).entries.length)' \
  packages/db/dist/migrations/meta/_journal.json)"
COMMIT="$(git rev-parse --short HEAD)$([ -z "$(git status --porcelain)" ] || echo "-dirty")"

say "3 · copying to ${TARGET}"
copy apps/api/dist/ /srv/piggy/api
copy apps/worker/dist/ /srv/piggy/worker
copy apps/portal/dist/ /srv/piggy/portal
copy apps/console/dist/ /srv/piggy/console
copy packages/db/dist/ /srv/piggy/migrations

say "4 · the migrations, on the box"
on_box sudo /usr/bin/systemctl start piggy-migrate
on_box sudo /usr/bin/journalctl -u piggy-migrate -n 20 --no-pager

say "5 · restarting piggy-api, piggy-worker and piggy-portal"
on_box sudo /usr/bin/systemctl restart piggy-api
on_box sudo /usr/bin/systemctl restart piggy-worker
on_box sudo /usr/bin/systemctl restart piggy-portal

say "6 · health, over HTTPS"
health "$MIGRATIONS"

say "7 · deployed"
printf '  commit %s, %s migrations, to %s\n' "$COMMIT" "$MIGRATIONS" "$TARGET"
