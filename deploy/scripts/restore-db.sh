#!/usr/bin/env bash
# Restore a backup-db.sh dump into an EMPTY database at a new provider.
# Usage: DATABASE_URL=postgresql://<new-provider>... ./restore-db.sh path/to/file.dump
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to the NEW database}"
DUMP="${1:?Pass the .dump file}"
DIR="$(cd "$(dirname "$DUMP")" && pwd)"
docker run --rm -v "$DIR":/in postgres:16 \
  pg_restore --no-owner --no-privileges --exit-on-error --dbname="$DATABASE_URL" "/in/$(basename "$DUMP")"
echo "Restore finished."
