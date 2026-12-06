#!/bin/sh
# Runs backup.sh every day at BACKUP_AT (HH:MM, in TZ). No cron daemon, no root.
set -eu
at=${BACKUP_AT:-02:30}
echo "backup: daily at $at ($TZ)"
while true; do
  now=$(date +%s)
  next=$(date -d "$(date +%Y-%m-%d) $at" +%s)
  [ "$next" -le "$now" ] && next=$((next + 86400))
  sleep $((next - now))
  backup.sh || echo "backup: FAILED (see above)" >&2
done
