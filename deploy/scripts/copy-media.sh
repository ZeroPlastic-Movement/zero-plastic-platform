#!/usr/bin/env bash
# Copy all photos/flyers from the old S3-compatible bucket to the new one (R2, S3, GCS, MinIO).
# Usage: set OLD_* and NEW_* variables below in your shell, then ./copy-media.sh
set -euo pipefail
: "${OLD_ENDPOINT:?}" "${OLD_KEY:?}" "${OLD_SECRET:?}" "${OLD_BUCKET:?}"
: "${NEW_ENDPOINT:?}" "${NEW_KEY:?}" "${NEW_SECRET:?}" "${NEW_BUCKET:?}"
docker run --rm \
  -e RCLONE_CONFIG_OLD_TYPE=s3 -e RCLONE_CONFIG_OLD_PROVIDER=Other \
  -e RCLONE_CONFIG_OLD_ENDPOINT="$OLD_ENDPOINT" -e RCLONE_CONFIG_OLD_ACCESS_KEY_ID="$OLD_KEY" \
  -e RCLONE_CONFIG_OLD_SECRET_ACCESS_KEY="$OLD_SECRET" \
  -e RCLONE_CONFIG_NEW_TYPE=s3 -e RCLONE_CONFIG_NEW_PROVIDER=Other \
  -e RCLONE_CONFIG_NEW_ENDPOINT="$NEW_ENDPOINT" -e RCLONE_CONFIG_NEW_ACCESS_KEY_ID="$NEW_KEY" \
  -e RCLONE_CONFIG_NEW_SECRET_ACCESS_KEY="$NEW_SECRET" \
  rclone/rclone sync "old:$OLD_BUCKET" "new:$NEW_BUCKET" --progress --checksum
