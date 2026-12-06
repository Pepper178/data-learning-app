#!/bin/sh
# One backup run. Every file is encrypted with age as it is written: no plaintext dump
# ever touches the disk. Layout under /backups (BACKUP_DIR on the host):
#   daily/<YYYY-MM-DD>/{app.dump.age, keycloak.dump.age, realm-learn.json.gz.age}
#   weekly/<YYYY-Www>/  (a copy of Sunday's daily set)
# Keeps 7 daily + 4 weekly sets, then mirrors /backups to R2 (rclone sync).
# Writes Prometheus metrics for node-exporter's textfile collector to /metrics.
set -eu
set -o pipefail

recipients=/etc/backup/age-recipients.txt
root=/backups
day=$(date +%Y-%m-%d)
dir=$root/daily/$day
tmp=$root/.partial-$day
metrics=/metrics/backup.prom
started=$(date +%s)

metric() { # name value help
  printf '# HELP %s %s\n# TYPE %s gauge\n%s %s\n' "$1" "$3" "$1" "$1" "$2"
}
write_metrics() {
  {
    metric learn_backup_last_success_timestamp_seconds "${last_ok:-0}" "End of the last complete local backup."
    metric learn_backup_last_size_bytes "${size:-0}" "Size of the last backup set."
    metric learn_backup_offsite_last_success_timestamp_seconds "${offsite_ok:-0}" "End of the last successful copy to R2."
  } > "$metrics.tmp" && mv "$metrics.tmp" "$metrics"
}
# Keep the previous values for whatever this run does not update.
last_ok=$(awk '/^learn_backup_last_success_timestamp_seconds /{print $2}' "$metrics" 2>/dev/null || true)
offsite_ok=$(awk '/^learn_backup_offsite_last_success_timestamp_seconds /{print $2}' "$metrics" 2>/dev/null || true)
size=$(awk '/^learn_backup_last_size_bytes /{print $2}' "$metrics" 2>/dev/null || true)

grep -q '^age1' "$recipients" || { echo "backup: no age public key in $recipients" >&2; exit 1; }
rm -rf "$tmp" && mkdir -p "$tmp"

echo "backup: $day"
for db in app keycloak; do
  PGPASSWORD=$BACKUP_DB_PASSWORD pg_dump -h postgres -U backup -d "$db" \
    --format=custom --compress=6 --no-password |
    age -R "$recipients" -o "$tmp/$db.dump.age"
  echo "  $db: $(wc -c < "$tmp/$db.dump.age") bytes"
done

# Realm `learn` (clients, roles, identity providers; Keycloak masks the secrets).
token=$(curl -fsS http://keycloak:8080/auth/realms/master/protocol/openid-connect/token \
  -d grant_type=password -d client_id=admin-cli \
  --data-urlencode "username=$KEYCLOAK_ADMIN_USER" \
  --data-urlencode "password=$KEYCLOAK_ADMIN_PASSWORD" |
  sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')
[ -n "$token" ] || { echo "backup: Keycloak admin login failed" >&2; exit 1; }
curl -fsS -X POST -H "Authorization: Bearer $token" \
  "http://keycloak:8080/auth/admin/realms/learn/partial-export?exportClients=true&exportGroupsAndRoles=true" |
  gzip -9 | age -R "$recipients" -o "$tmp/realm-learn.json.gz.age"
echo "  realm: $(wc -c < "$tmp/realm-learn.json.gz.age") bytes"

# Complete: publish the set.
rm -rf "$dir" && mkdir -p "$root/daily" && mv "$tmp" "$dir"
if [ "$(date +%u)" = 7 ]; then
  week=$(date +%G-W%V)
  rm -rf "$root/weekly/$week" && mkdir -p "$root/weekly" && cp -r "$dir" "$root/weekly/$week"
fi

# Retention: newest 7 daily and 4 weekly sets.
prune() { # dir keep
  [ -d "$1" ] || return 0
  ls -1 "$1" | sort -r | tail -n +$(($2 + 1)) | while read -r old; do rm -rf "${1:?}/$old"; done
}
prune "$root/daily" 7
prune "$root/weekly" 4

last_ok=$(date +%s)
size=$(du -sb "$dir" | cut -f1)
write_metrics
echo "backup: done in $((last_ok - started))s"

# Off the VM: mirror to R2 (deletes there what retention removed here).
if [ -n "${R2_BUCKET:-}" ] && [ -n "${R2_ACCOUNT_ID:-}" ]; then
  if rclone sync "$root" "r2:$R2_BUCKET" --exclude '.partial-*/**' --s3-no-check-bucket \
    --retries 3 --stats-one-line -q; then
    offsite_ok=$(date +%s)
    write_metrics
    echo "backup: copied to R2 bucket $R2_BUCKET"
  else
    echo "backup: copy to R2 FAILED" >&2
    exit 1
  fi
else
  echo "backup: R2 not configured, local copy only" >&2
fi
