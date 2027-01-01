#!/usr/bin/env bash
# Remove the whole app from this machine: containers, volumes (ALL accounts, progress and
# metrics), networks and images of the Compose projects `learn` (prod) and `learn-dev`.
#   make wipe                asks you to type "wipe", then backs up, then removes
#   make wipe BACKUP=no      without the backup first
# Kept: the repository, deploy/.env, .image-tag and every backup (BACKUP_DIR and R2).
# Everything is found by its Compose project label, so other projects are never touched.
set -euo pipefail
cd "$(dirname "$0")"

read -ra projects <<<"${PROJECTS:-learn learn-dev}"
registry=${REGISTRY:-ghcr.io/pepper178}
backup_dir=$(grep -E '^BACKUP_DIR=' "${ENV_FILE:-.env}" 2>/dev/null | tail -1 | cut -d= -f2- || true)
backup_dir=${backup_dir:-./backups}

containers=() volumes=() networks=()
for p in "${projects[@]}"; do
  label="label=com.docker.compose.project=$p"
  mapfile -t -O "${#containers[@]}" containers < <(docker ps -a --filter "$label" --format '{{.Names}}')
  mapfile -t -O "${#volumes[@]}" volumes < <(docker volume ls --filter "$label" --format '{{.Name}}')
  mapfile -t -O "${#networks[@]}" networks < <(docker network ls --filter "$label" --format '{{.Name}}')
done
# Our own images in every tag, and the public ones these containers use (Grafana, ...).
mapfile -t images < <({
  docker images --format '{{.Repository}}:{{.Tag}}' | grep "^$registry/learn-" || true
  [ ${#containers[@]} -eq 0 ] || docker inspect --format '{{.Config.Image}}' "${containers[@]}"
} | sort -u)

if [ $((${#containers[@]} + ${#volumes[@]} + ${#networks[@]} + ${#images[@]})) -eq 0 ]; then
  echo "nothing to remove"
  exit 0
fi

show() { local title=$1; shift; echo "$title ($#)"; [ $# -eq 0 ] || printf '   %s\n' "$@"; }
echo "This removes the learning app from this machine, with all accounts and progress:"
show "containers" "${containers[@]}"
show "volumes (the data)" "${volumes[@]}"
show "networks" "${networks[@]}"
show "images" "${images[@]}"
echo "Kept: this repository, deploy/.env and the backups in $backup_dir"

backup_from=
if [ "${BACKUP:-yes}" = no ]; then
  echo "Backup first: NO (BACKUP=no)"
else
  for p in "${projects[@]}"; do
    [ "$p" = learn-dev ] && continue
    backup_from=$(docker ps -q --filter "label=com.docker.compose.project=$p" \
      --filter label=com.docker.compose.service=backup)
    [ -z "$backup_from" ] || break
  done
  if [ -n "$backup_from" ]; then
    echo "Backup first: yes"
  elif printf '%s\n' "${volumes[@]}" | grep -v '^learn-dev_' | grep -q '_pgdata$'; then
    echo "!! there is a database, but the backup service is not running, so no backup can be made." >&2
    echo "!! Run \`make up\` first, or use \`make wipe BACKUP=no\` to delete it without one." >&2
    exit 1
  fi
fi

read -rp 'Type "wipe" to continue: ' answer || true
[ "${answer:-}" = wipe ] || { echo "stopped, nothing was removed"; exit 1; }

if [ -n "$backup_from" ]; then
  echo "== backup"
  docker exec "$backup_from" backup.sh ||
    { echo "!! the backup failed, nothing was removed" >&2; exit 1; }
fi

echo "== removing"
if [ ${#containers[@]} -gt 0 ]; then
  docker stop "${containers[@]}" >/dev/null
  docker rm -v "${containers[@]}" >/dev/null
fi
[ ${#volumes[@]} -eq 0 ] || docker volume rm "${volumes[@]}" >/dev/null
[ ${#networks[@]} -eq 0 ] || docker network rm "${networks[@]}" >/dev/null
# Without force: an image that another project's container uses stays.
for image in "${images[@]}"; do
  docker image rm "$image" >/dev/null 2>&1 || echo "   kept image $image (in use or already gone)"
done
echo "== done. To start again with empty databases: make update"
