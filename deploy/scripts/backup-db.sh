#!/usr/bin/env bash
# Dump the database to a portable file that restores on ANY PostgreSQL provider.
# Usage: DATABASE_URL=postgresql://... ./backup-db.sh [output-dir]
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL}"
OUT_DIR="${1:-.}"
FILE="$OUT_DIR/zeroplastic-$(date +%Y%m%d-%H%M%S).dump"
docker run --rm -v "$(cd "$OUT_DIR" && pwd)":/out postgres:16 \
  pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" \
  --file="/out/$(basename "$FILE")"
echo "Backup written: $FILE"
