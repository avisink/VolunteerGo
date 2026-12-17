#!/usr/bin/env bash
# Daily encrypted database backup (SRS TE-04, DM-08, NFR-REL-01; D-API-015).
#
# Dumps the app's tables (the `public` schema) with pg_dump, checks the dump
# can be read back, encrypts it with AES-256 (gpg, symmetric), and deletes the
# unencrypted copy. GitHub Actions runs it daily from
# .github/workflows/scheduled-jobs.yml and keeps the result for 14 days.
#
# Usage: BACKUP_DATABASE_URL=... BACKUP_PASSPHRASE=... jobs/backup.sh [out-dir]
#   BACKUP_DATABASE_URL  Supabase *session* pooler string (port 5432). pg_dump
#                        doesn't work through the transaction pooler (6543).
#   BACKUP_PASSPHRASE    Encrypts the dump. Without it the backup can't be
#                        read, so keep it in a password manager.
#   PG_IMAGE             Optional, e.g. postgres:17. Runs pg_dump/pg_restore
#                        from that Docker image instead of the local ones, so
#                        the client is at least as new as the server.
#
# Restore steps are in VolunteerAPI/README.md ("Scheduled jobs").
set -euo pipefail

: "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL is not set (in GitHub Actions it comes from the SUPABASE_DIRECT_URL secret)}"
: "${BACKUP_PASSPHRASE:?BACKUP_PASSPHRASE is not set (in GitHub Actions it comes from the BACKUP_PASSPHRASE secret)}"

out_dir="${1:-backups}"
stamp="$(date -u +%Y-%m-%dT%H%MZ)"
plain="$out_dir/volunteergo-$stamp.dump"
encrypted="$plain.gpg"

umask 077 # dump files readable by this user only
mkdir -p "$out_dir"
gnupg_home="$(mktemp -d)"
trap 'rm -f "$plain"; rm -rf "$gnupg_home"' EXIT # never leave a plain dump behind

# Run a PostgreSQL client tool locally, or in Docker when PG_IMAGE is set.
# The URL travels as an environment variable, never as a command-line argument.
pg() {
  if [[ -n "${PG_IMAGE:-}" ]]; then
    docker run --rm -i --network host -e BACKUP_DATABASE_URL "$PG_IMAGE" "$@"
  else
    "$@"
  fi
}

echo "backup: dumping the public schema"
# Custom format (compressed, restorable table by table). Only `public` holds app
# data: Supabase's own schemas (auth, storage, ...) aren't used, because users
# sign in with Firebase. No owners or grants, so it restores into any project.
pg sh -c 'pg_dump --format=custom --schema=public --no-owner --no-privileges "$BACKUP_DATABASE_URL"' > "$plain"

# A dump that pg_restore can't list is no backup. Fail the run instead of
# uploading it.
tables="$(pg pg_restore --list < "$plain" | grep -c ' TABLE public ' || true)"
if [[ "$tables" -eq 0 ]]; then
  echo "backup: the dump contains no tables; not keeping it" >&2
  exit 1
fi
echo "backup: dump is readable and has $tables tables ($(du -h "$plain" | cut -f1))"

gpg --homedir "$gnupg_home" --batch --yes --quiet --pinentry-mode loopback \
  --symmetric --cipher-algo AES256 --passphrase-fd 3 \
  --output "$encrypted" "$plain" 3<<<"$BACKUP_PASSPHRASE"

echo "backup: wrote $(basename "$encrypted")"
