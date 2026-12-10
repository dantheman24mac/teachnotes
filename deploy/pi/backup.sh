#!/usr/bin/env bash
set -euo pipefail

SUPABASE_DIR=${SUPABASE_DIR:-/srv/teachnotes/supabase}
BACKUP_DIR=${BACKUP_DIR:-/srv/teachnotes/backups}
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DESTINATION="$BACKUP_DIR/$STAMP"

umask 077
mkdir -p "$DESTINATION"

cd "$SUPABASE_DIR"
docker compose exec -T db pg_dump \
  --username postgres \
  --dbname postgres \
  --format custom \
  --no-owner \
  --no-privileges > "$DESTINATION/postgres.dump"

tar -C "$SUPABASE_DIR" -czf "$DESTINATION/storage.tar.gz" volumes/storage
sha256sum "$DESTINATION/postgres.dump" "$DESTINATION/storage.tar.gz" > "$DESTINATION/SHA256SUMS"

printf 'TeachNotes backup completed: %s\n' "$DESTINATION"

# A backup on the same disk as the database does not survive disk failure.
# Set BACKUP_RSYNC_TARGET (for example "nas:/srv/teachnotes-backups" or
# "user@example.host:/srv/teachnotes-backups") to copy each backup off-device
# right after it is written and verified locally by its checksums.
if [ -n "${BACKUP_RSYNC_TARGET:-}" ]; then
  rsync -a "$DESTINATION/" "${BACKUP_RSYNC_TARGET%/}/$STAMP/"
  printf 'TeachNotes backup copied off-device: %s/%s\n' "$BACKUP_RSYNC_TARGET" "$STAMP"
else
  printf 'WARNING: no BACKUP_RSYNC_TARGET set; this backup exists only on this device.\n' >&2
fi
