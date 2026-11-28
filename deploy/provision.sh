#!/usr/bin/env bash
# Piggy's box from nothing. One DigitalOcean droplet, Ubuntu 24.04 LTS, run
# as root; every step is safe to run again. The box may be shared with
# another app: this script never edits a file of the other app's.
#
# From the Mac, at the repo's root (README.md, step 3):
#   rsync -a deploy/ .env.example root@HOST:/root/piggy-deploy/
#   ssh root@HOST PIGGY_DOMAIN=<piggy host> PIGGY_PORTAL_HOSTS="<go host>, <creators host>" \
#     bash /root/piggy-deploy/provision.sh
#
# PIGGY_PORTAL_HOSTS names the creators' portal's hosts, comma between. Both
# settings are required on the first run; a second run reads them back from
# /etc/caddy/piggy.env.
#
# What it puts on the box:
#   Node 22 (NodeSource) and Caddy (its apt repository), each only if
#   missing · Postgres 17 (the PostgreSQL apt repository), on localhost only,
#   with the role and database `piggy` · ufw open on 22, 80 and 443 only ·
#   unattended security upgrades · age and curl, for the backup · the user
#   `piggy`, who owns /srv/piggy/{api,worker,portal,console,migrations}, logs in
#   with the keys root has (deploy.sh copies as `piggy`) and may restart its
#   own services and start its migrations, nothing more · /etc/piggy/piggy.env,
#   root-only, from .env.example with the box's own values made once ·
#   /etc/piggy/backup.env, root-only, its six names left for the owner · the
#   units piggy-api, piggy-worker, piggy-portal, piggy-migrate,
#   piggy-backup and its timer · Piggy's Caddy sites (its own host and the
#   portal's), /etc/caddy/sites/piggy.caddy.
#
# Caddy, shared or alone: the root /etc/caddy/Caddyfile becomes
# `import /etc/caddy/sites/*.caddy` only when it is missing or is the
# package's own default. If it holds anything else and doesn't import the
# sites, provisioning stops before touching the box: that file is the other
# app's, and splitting it is that app's work.
#
# What it does not do, on purpose: the backup's settings, the owner,
# the connections' keys, DNS and the droplet are the owner's (README.md).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_MAJOR=22
PG_MAJOR=17
USER_NAME=piggy
HOME_DIR=/var/lib/piggy
APP_DIR=/srv/piggy
ENV_DIR=/etc/piggy
ENV_FILE="${ENV_DIR}/piggy.env"
BACKUP_ENV="${ENV_DIR}/backup.env"
LIB_DIR=/usr/local/lib/piggy
CADDYFILE=/etc/caddy/Caddyfile
SITES_DIR=/etc/caddy/sites
SITES_IMPORT="import ${SITES_DIR}/*.caddy"
UNITS=(piggy-api.service piggy-worker.service piggy-portal.service piggy-migrate.service piggy-backup.service piggy-backup.timer)

say() { printf '\n== %s\n' "$*"; }

# set_setting FILE NAME VALUE: the line `NAME=…`, or its commented-out
# `# NAME=…`, becomes `NAME=VALUE`; appended when the file has neither.
# The value is never on a command line or in a pattern.
set_setting() {
  local file=$1
  NAME=$2 VALUE=$3 awk '
    $0 ~ ("^(# )?" ENVIRON["NAME"] "=") { if (!done) print ENVIRON["NAME"] "=" ENVIRON["VALUE"]; done = 1; next }
    { print }
    END { if (!done) print ENVIRON["NAME"] "=" ENVIRON["VALUE"] }
  ' "$file" >"${file}.new"
  mv "${file}.new" "$file"
}

# caddy_root_state FILE [DEFAULT_MD5]: `write` when the root Caddyfile is
# missing or is the package's default (its md5 as dpkg recorded it), `shared`
# when it already imports the sites, `foreign` otherwise.
caddy_root_state() {
  local file=$1 default_md5=${2:-}
  if [ ! -f "$file" ]; then echo write; return; fi
  if [ -n "$default_md5" ] && [ "$(md5sum "$file" | cut -d' ' -f1)" = "$default_md5" ]; then echo write; return; fi
  if grep -Eq "^[[:space:]]*import[[:space:]]+${SITES_DIR}/\*\.caddy[[:space:]]*$" "$file"; then echo shared; return; fi
  echo foreign
}

# The md5 dpkg recorded for the caddy package's own Caddyfile, if caddy is installed.
caddy_default_md5() {
  dpkg-query -W -f='${Conffiles}\n' caddy 2>/dev/null | awk -v f="$CADDYFILE" '$1 == f { print $2 }'
}

# The settings that only the Mac's tests read: the test databases, the
# worktree's namespace, the smoke's port, the test owner, and the Mac's leave to
# sign a draft creator agreement, the sample ledger's and the pictures' knobs.
# The box has none of them.
TEST_ONLY='PIGGY_TEST_[A-Z_]+|PIGGY_SMOKE_PORT|PIGGY_ALLOW_DRAFT_AGREEMENT|PIGGY_SAMPLE_[A-Z_]+|PIGGY_PICTURES[A-Z_]*'

# make_settings EXAMPLE OUT DOMAIN DB_PASSWORD: piggy.env from .env.example,
# without its test-only paragraphs, with the box's own values. Run once; a
# re-run leaves the file as it is.
make_settings() {
  local example=$1 out=$2 domain=$3 password=$4
  {
    echo "# Piggy on this box: root-only (mode 600), read by systemd for piggy-api,"
    echo "# piggy-worker and piggy-migrate. What each variable is: .env.example. Never in git."
    echo
    # .env.example's paragraphs, blank-line separated; one naming a test-only setting is left out.
    TEST_ONLY="$TEST_ONLY" awk 'BEGIN { RS = ""; ORS = "\n\n" } $0 !~ ("(^|\n)(# )?(" ENVIRON["TEST_ONLY"] ")=")' "$example"
  } >"$out"
  set_setting "$out" DATABASE_URL "postgresql://${USER_NAME}:${password}@127.0.0.1:5432/piggy"
  set_setting "$out" BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
  set_setting "$out" PIGGY_SECRET_KEY "$(openssl rand -base64 32)"
  set_setting "$out" BETTER_AUTH_URL "https://${domain}"
  set_setting "$out" PIGGY_PUBLIC_URL "https://${domain}"
  set_setting "$out" HOST 127.0.0.1
  set_setting "$out" PORT 4311
  set_setting "$out" PIGGY_FETCH live
  set_setting "$out" PIGGY_REQUIRE_TWO_FACTOR true
}

as_postgres() { (cd / && runuser -u postgres -- "$@"); }

main() {
  export DEBIAN_FRONTEND=noninteractive
  [ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }
  for file in piggy.caddy backup.sh .env.example "${UNITS[@]}"; do
    [ -f "${HERE}/${file}" ] || { echo "missing ${HERE}/${file}: copy the kit and .env.example beside this script (README.md, step 3)" >&2; exit 1; }
  done

  local domain="${PIGGY_DOMAIN:-}"
  if [ -z "$domain" ] && [ -f /etc/caddy/piggy.env ]; then
    domain="$(sed -n 's/^PIGGY_DOMAIN=//p' /etc/caddy/piggy.env)"
  fi
  [ -n "$domain" ] || { echo "!! PIGGY_DOMAIN not given: run again as  PIGGY_DOMAIN=<piggy host> bash $0" >&2; exit 1; }
  local portal_hosts="${PIGGY_PORTAL_HOSTS:-}"
  if [ -z "$portal_hosts" ] && [ -f /etc/caddy/piggy.env ]; then
    portal_hosts="$(sed -n 's/^PIGGY_PORTAL_HOSTS="\(.*\)"$/\1/p' /etc/caddy/piggy.env)"
  fi
  [ -n "$portal_hosts" ] || { echo "!! PIGGY_PORTAL_HOSTS not given: run again with  PIGGY_PORTAL_HOSTS=\"<go host>, <creators host>\"" >&2; exit 1; }

  # --- 0 · Caddy's root, before anything changes ------------------------------
  local caddy_root
  caddy_root="$(caddy_root_state "$CADDYFILE" "$(caddy_default_md5)")"
  if [ "$caddy_root" = foreign ]; then
    cat >&2 <<STOP
!! ${CADDYFILE} holds another site and doesn't import ${SITES_DIR}/*.caddy.
   It is another app's file, and Piggy never edits it. Split it first: the
   root becomes the one line
       ${SITES_IMPORT}
   with the other app's block in its own file under ${SITES_DIR}/. Run this again once it is.
   Nothing on this box was changed.
STOP
    exit 1
  fi

  # --- 1 · the packages -------------------------------------------------------
  say "apt: the basics, and age and curl for the backup"
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl gnupg rsync ufw openssl age \
    debian-keyring debian-archive-keyring apt-transport-https unattended-upgrades

  # --- 2 · the firewall, before anything listens ------------------------------
  say "ufw: 22, 80 and 443 in; nothing else"
  ufw allow OpenSSH
  ufw allow 80/tcp
  ufw allow 443/tcp
  ufw allow 443/udp
  ufw --force enable
  ufw status verbose

  # --- 3 · security upgrades, unattended --------------------------------------
  say "unattended-upgrades: the security pocket, daily"
  printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' \
    >/etc/apt/apt.conf.d/20auto-upgrades
  systemctl enable --now unattended-upgrades

  # --- 4 · node ---------------------------------------------------------------
  if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" != "$NODE_MAJOR" ]; then
    say "node ${NODE_MAJOR} from NodeSource"
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
    apt-get install -y -qq nodejs
  fi
  node --version

  # --- 5 · caddy --------------------------------------------------------------
  if ! command -v caddy >/dev/null 2>&1; then
    say "caddy from its apt repository (the unit, the user, /etc/caddy)"
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' >/etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq
    apt-get install -y -qq caddy
  fi
  caddy version

  # --- 6 · postgres -----------------------------------------------------------
  if [ ! -d "/etc/postgresql/${PG_MAJOR}/main" ]; then
    say "postgres ${PG_MAJOR} from the PostgreSQL apt repository"
    install -d /usr/share/postgresql-common/pgdg
    curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc
    # shellcheck source=/dev/null
    . /etc/os-release
    echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" \
      >/etc/apt/sources.list.d/pgdg.list
    apt-get update -qq
    apt-get install -y -qq "postgresql-${PG_MAJOR}"
  fi
  local listen="/etc/postgresql/${PG_MAJOR}/main/conf.d/piggy.conf"
  local wanted="listen_addresses = 'localhost'"
  if [ "$(cat "$listen" 2>/dev/null)" != "$wanted" ]; then
    say "postgres: on localhost only"
    echo "$wanted" >"$listen"
    systemctl restart postgresql
  fi
  systemctl enable --now postgresql
  if [ "$(as_postgres psql -tAc "select 1 from pg_roles where rolname = '${USER_NAME}'")" != 1 ]; then
    say "postgres: the role ${USER_NAME}"
    as_postgres psql -v ON_ERROR_STOP=1 -c "create role ${USER_NAME} login"
  fi
  if [ "$(as_postgres psql -tAc "select 1 from pg_database where datname = 'piggy'")" != 1 ]; then
    say "postgres: the database piggy, owned by ${USER_NAME}"
    as_postgres createdb -O "$USER_NAME" piggy
  fi

  # --- 7 · the user and its folders -------------------------------------------
  if ! id "$USER_NAME" >/dev/null 2>&1; then
    say "the user ${USER_NAME}"
    useradd --system --create-home --home-dir "$HOME_DIR" --shell /bin/bash "$USER_NAME"
  fi
  install -d -o "$USER_NAME" -g "$USER_NAME" -m 0755 "$APP_DIR" \
    "${APP_DIR}/api" "${APP_DIR}/worker" "${APP_DIR}/portal" "${APP_DIR}/console" "${APP_DIR}/migrations"
  install -d -o "$USER_NAME" -g "$USER_NAME" -m 0700 "${HOME_DIR}/.ssh"
  if [ -f /root/.ssh/authorized_keys ]; then
    say "the keys that reach root reach ${USER_NAME} too, for deploy.sh"
    install -o "$USER_NAME" -g "$USER_NAME" -m 0600 /root/.ssh/authorized_keys "${HOME_DIR}/.ssh/authorized_keys"
  else
    echo "!! /root/.ssh/authorized_keys is missing: add your key to ${HOME_DIR}/.ssh/authorized_keys before deploying"
  fi
  {
    printf '%s ALL=(root) NOPASSWD: ' "$USER_NAME"
    printf '/usr/bin/systemctl restart piggy-api, /usr/bin/systemctl restart piggy-worker, '
    printf '/usr/bin/systemctl restart piggy-portal, '
    printf '/usr/bin/systemctl start piggy-migrate, '
    printf '/usr/bin/systemctl status piggy-api, /usr/bin/systemctl status piggy-worker, '
    printf '/usr/bin/systemctl status piggy-portal, '
    printf '/usr/bin/journalctl -u piggy-migrate -n 20 --no-pager\n'
  } >/etc/sudoers.d/piggy-deploy
  chmod 0440 /etc/sudoers.d/piggy-deploy
  visudo -cf /etc/sudoers.d/piggy-deploy

  # --- 8 · the settings, made once --------------------------------------------
  install -d -o root -g root -m 0700 "$ENV_DIR"
  if [ ! -f "$ENV_FILE" ]; then
    say "the settings ${ENV_FILE}: every name from .env.example, the box's own values made once"
    local password
    password="$(openssl rand -hex 24)"
    # The role's password and the file are made together, so they always
    # match. The statement goes in on stdin, so the password is on no command line.
    printf "alter role %s password '%s';\n" "$USER_NAME" "$password" |
      as_postgres psql -v ON_ERROR_STOP=1 -q >/dev/null
    (umask 077 && make_settings "${HERE}/.env.example" "$ENV_FILE" "$domain" "$password")
  else
    echo "${ENV_FILE} exists: left as it is"
  fi
  chown root:root "$ENV_FILE"
  chmod 0600 "$ENV_FILE"
  if [ ! -f "$BACKUP_ENV" ]; then
    say "the backup's settings ${BACKUP_ENV}: six names, the owner's to fill (README.md, step 4)"
    cat >"$BACKUP_ENV" <<'BACKUP'
# Piggy's backup on this box: root-only (mode 600), read by systemd for
# piggy-backup. Never in git. What each is: deploy/README.md, step 4.
# The public half of the backup's age key (age1…); the private half stays with the owner.
PIGGY_BACKUP_RECIPIENT=
# The S3 bucket the backups go to, and its region.
PIGGY_BACKUP_BUCKET=
AWS_REGION=
# The access key of the IAM user that may only put objects in that bucket:
# it can't list, read or delete them. Never the account's own.
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
# Optional: a heartbeat URL, pinged after each night that succeeded.
PIGGY_BACKUP_HEARTBEAT=
BACKUP
  else
    echo "${BACKUP_ENV} exists: left as it is"
  fi
  chown root:root "$BACKUP_ENV"
  chmod 0600 "$BACKUP_ENV"

  # --- 9 · the units, and the backup's script ---------------------------------
  say "systemd: ${UNITS[*]}"
  install -d -m 0755 "$LIB_DIR"
  install -m 0755 "${HERE}/backup.sh" "${LIB_DIR}/backup.sh"
  for unit in "${UNITS[@]}"; do
    install -m 0644 "${HERE}/${unit}" "/etc/systemd/system/${unit}"
  done
  systemctl daemon-reload
  # Enabled now; each starts once deploy.sh has put its file in place (ConditionPathExists).
  systemctl enable piggy-api piggy-worker piggy-portal
  systemctl enable --now piggy-backup.timer
  if [ -f "${APP_DIR}/api/server.mjs" ]; then systemctl restart piggy-api piggy-worker; fi
  if [ -f "${APP_DIR}/portal/portal.mjs" ]; then systemctl restart piggy-portal; fi

  # --- 10 · caddy: Piggy's site, and the root if it is ours to write -----------
  say "caddy: ${SITES_DIR}/piggy.caddy, for ${domain}"
  {
    echo "PIGGY_DOMAIN=${domain}"
    echo "PIGGY_PORTAL_HOSTS=\"${portal_hosts}\""
  } >/etc/caddy/piggy.env
  chmod 0644 /etc/caddy/piggy.env
  install -d -m 0755 /etc/systemd/system/caddy.service.d
  printf '[Service]\nEnvironmentFile=/etc/caddy/piggy.env\n' >/etc/systemd/system/caddy.service.d/piggy.conf
  install -d -o caddy -g caddy -m 0755 /var/log/caddy
  install -d -m 0755 "$SITES_DIR"
  install -m 0644 "${HERE}/piggy.caddy" "${SITES_DIR}/piggy.caddy"
  if [ "$caddy_root" = write ]; then
    echo "${CADDYFILE}: the package's default, or none; it becomes the root that imports every site"
    printf '# The root of this box'"'"'s front door: one file per site in %s.\n%s\n' "$SITES_DIR" "$SITES_IMPORT" >"$CADDYFILE"
  else
    echo "${CADDYFILE} already imports ${SITES_DIR}/*.caddy: left as it is"
  fi
  # Every site's own setting, as the caddy service reads them (each kit's drop-in).
  # Validated as the user caddy: validating opens each site's access log, and a
  # log made by root is one the service, running as caddy, can't open.
  if (set -a && for env in /etc/caddy/*.env; do . "$env"; done && runuser -u caddy -- caddy validate --config "$CADDYFILE" --adapter caddyfile); then
    systemctl daemon-reload
    systemctl enable --now caddy
    systemctl reload caddy || systemctl restart caddy
  else
    echo "!! ${CADDYFILE} does not validate; caddy left as it was" >&2
    exit 1
  fi

  say "done. What remains is the owner's (deploy/README.md): the backup's settings in ${BACKUP_ENV}, then deploy.sh from the Mac, then the owner"
}

# Sourced by a check, only the functions above are read; run, it provisions.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then main "$@"; fi
