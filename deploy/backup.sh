#!/usr/bin/env bash
# Piggy's nightly backup, run by piggy-backup.service
# as the user `postgres` at 03:30 UTC. In order, and any step failing stops
# the rest:
#   1. `pg_dump -Fc` of the database;
#   2. the dump restored into a scratch database, every table of the schema
#      checked there with its row count, and the scratch dropped: each
#      night's dump is proven to open without the private key on the box;
#   3. the dump encrypted with `age` to PIGGY_BACKUP_RECIPIENT, the public
#      half of a key whose private half stays with the owner;
#   4. uploaded to the S3 bucket PIGGY_BACKUP_BUCKET, at its root, named by
#      its UTC time, signed by curl's own AWS Signature V4;
#   5. PIGGY_BACKUP_HEARTBEAT pinged, if it is set: on success only, so a
#      silent night raises the heartbeat service's alarm.
#
# Nothing here prunes. The bucket's lifecycle keeps each backup 90 days (a
# replaced version 30), and the key on the box may only put objects: it
# can't list, read or delete them, by design, so a box broken into cannot
# erase its backups.
#
# The database is reached as libpq is told (PGHOST, PGPORT, PGUSER, …): on
# the box, the local socket as `postgres`. A local check points the database,
# the scratch and S3 elsewhere with the settings below (PIGGY_S3_ENDPOINT,
# a stand-in's address), never a real key. The key goes to curl in a config
# read from a file descriptor, so it is never on a command line.
set -euo pipefail

: "${PIGGY_BACKUP_RECIPIENT:?set PIGGY_BACKUP_RECIPIENT in /etc/piggy/backup.env: the age public key}"
: "${PIGGY_BACKUP_BUCKET:?set PIGGY_BACKUP_BUCKET in /etc/piggy/backup.env: the S3 bucket}"
: "${AWS_REGION:?set AWS_REGION in /etc/piggy/backup.env: the region of the bucket}"
: "${AWS_ACCESS_KEY_ID:?set AWS_ACCESS_KEY_ID in /etc/piggy/backup.env: the access key of the backup user}"
: "${AWS_SECRET_ACCESS_KEY:?set AWS_SECRET_ACCESS_KEY in /etc/piggy/backup.env: the secret of that access key}"
DATABASE="${PIGGY_BACKUP_DATABASE:-piggy}"
SCRATCH="${PIGGY_RESTORE_DATABASE:-piggy_restore_check}"
HEARTBEAT="${PIGGY_BACKUP_HEARTBEAT:-}"
# The bucket's address: virtual-hosted on AWS; path style on a local check's stand-in.
if [ -n "${PIGGY_S3_ENDPOINT:-}" ]; then
  S3_URL="${PIGGY_S3_ENDPOINT}/${PIGGY_BACKUP_BUCKET}"
else
  S3_URL="https://${PIGGY_BACKUP_BUCKET}.s3.${AWS_REGION}.amazonaws.com"
fi

NAME="piggy-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
WORK="$(mktemp -d)"
cleanup() {
  dropdb --if-exists "$SCRATCH" >/dev/null 2>&1 || true
  rm -rf "${WORK:?}"
}
trap cleanup EXIT

say() { printf '== %s\n' "$*"; }

# The schema's tables, as `schema.table`, one a line.
tables_of() {
  psql -d "$1" -v ON_ERROR_STOP=1 -tAc \
    "select schemaname || '.' || tablename from pg_tables
     where schemaname not in ('pg_catalog', 'information_schema') order by 1"
}

say "1 · the dump of ${DATABASE}"
tables_of "$DATABASE" >"${WORK}/tables"
pg_dump -Fc -d "$DATABASE" -f "${WORK}/piggy.dump"
echo "$(wc -c <"${WORK}/piggy.dump" | tr -d ' ') bytes, $(wc -l <"${WORK}/tables" | tr -d ' ') tables"

say "2 · restored into ${SCRATCH}, each table counted"
dropdb --if-exists "$SCRATCH"
createdb -T template0 "$SCRATCH"
pg_restore --no-owner --no-privileges --exit-on-error -d "$SCRATCH" "${WORK}/piggy.dump"
missing=0
while IFS= read -r table; do
  schema_name="${table%%.*}" table_name="${table#*.}"
  present="$(psql -d "$SCRATCH" -v ON_ERROR_STOP=1 -tAc "select to_regclass(format('%I.%I', '${schema_name}', '${table_name}')) is not null")"
  if [ "$present" != t ]; then
    printf '  %-48s MISSING\n' "$table"
    missing=$((missing + 1))
    continue
  fi
  rows="$(psql -d "$SCRATCH" -v ON_ERROR_STOP=1 -tAc "select count(*) from \"${schema_name}\".\"${table_name}\"")"
  printf '  %-48s %s rows\n' "$table" "$rows"
done <"${WORK}/tables"
[ "$missing" -eq 0 ] || { echo "!! ${missing} tables missing from the restore: the dump is not sent" >&2; exit 1; }
dropdb "$SCRATCH"

say "3 · encrypted to the backup's public key"
age -r "$PIGGY_BACKUP_RECIPIENT" -o "${WORK}/${NAME}" "${WORK}/piggy.dump"
rm -f "${WORK}/piggy.dump"

say "4 · uploaded to s3://${PIGGY_BACKUP_BUCKET}/${NAME}"
# The access key as curl's user, from a config on a file descriptor; the
# payload unsigned, as S3 allows over HTTPS.
curl -fsS --max-time 600 --aws-sigv4 "aws:amz:${AWS_REGION}:s3" \
  -K <(printf 'user = "%s:%s"\n' "$AWS_ACCESS_KEY_ID" "$AWS_SECRET_ACCESS_KEY") \
  -H 'x-amz-content-sha256: UNSIGNED-PAYLOAD' \
  -T "${WORK}/${NAME}" "${S3_URL}/${NAME}"

if [ -n "$HEARTBEAT" ]; then
  say "5 · the heartbeat"
  curl -fsS --max-time 10 --retry 3 "$HEARTBEAT" >/dev/null
fi
say "done: s3://${PIGGY_BACKUP_BUCKET}/${NAME}"
