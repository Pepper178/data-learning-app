#!/usr/bin/env bash
# Restore drill: decrypt one backup set into a throwaway Postgres and compare the user
# counts with the live database. Nothing touches the live stack.
#   ./restore.sh [set] <age private key file>
#   set: daily/<YYYY-MM-DD> or weekly/<YYYY-Www> under BACKUP_DIR (default: newest daily)
# The private key is the owner's; copy it to the VM only for the drill (e.g. to
# /dev/shm, which is memory) and delete it afterwards.
set -euo pipefail
cd "$(dirname "$0")"

if [ $# -eq 1 ]; then set_name=""; key=$1; else set_name=$1; key=${2:?usage: restore.sh [set] <key>}; fi
[ -f "$key" ] || { echo "no such key file: $key" >&2; exit 1; }
env_file=${ENV_FILE:-.env}
backup_dir=$(grep -E '^BACKUP_DIR=' "$env_file" | cut -d= -f2- || true)
backup_dir=${backup_dir:-./backups}
backup_dir=$(cd "$backup_dir" && pwd)
if [ -z "$set_name" ]; then
  set_name=daily/$(ls -1 "$backup_dir/daily" | sort | tail -1)
fi
[ -d "$backup_dir/$set_name" ] || { echo "no backup set $backup_dir/$set_name" >&2; exit 1; }
registry=${REGISTRY:-ghcr.io/pepper178}
tag=${IMAGE_TAG:-$(cat .image-tag 2>/dev/null || echo local)}

net=learn-restore-$$
cleanup() {
  docker rm -f "$net-db" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "== restoring $set_name into a scratch Postgres"
docker network create --internal "$net" >/dev/null
docker run -d --name "$net-db" --network "$net" --network-alias scratch \
  -e POSTGRES_PASSWORD=scratch --tmpfs /var/lib/postgresql/data:uid=70,gid=70 \
  "$registry/learn-postgres:$tag" >/dev/null
for _ in $(seq 60); do
  docker exec "$net-db" pg_isready -U postgres -q 2>/dev/null && break
  sleep 1
done

docker run --rm --network "$net" --read-only --tmpfs /tmp --cap-drop ALL --user "$(id -u):$(id -g)" \
  --security-opt no-new-privileges:true \
  -v "$backup_dir:/backups:ro" -v "$(realpath "$key"):/run/age-key:ro" \
  --entrypoint restore-inside.sh "$registry/learn-backup:$tag" "$set_name" /run/age-key

echo "== live database, for comparison"
compose=(docker compose --env-file "$env_file" -f compose.yaml)
echo "users in live app:          $("${compose[@]}" exec -T postgres psql -U postgres -d app -tAc 'SELECT count(*) FROM users')"
echo "users in live keycloak:     $("${compose[@]}" exec -T postgres psql -U postgres -d keycloak -tAc "SELECT count(*) FROM user_entity u JOIN realm r ON r.id = u.realm_id WHERE r.name = 'learn'")"
