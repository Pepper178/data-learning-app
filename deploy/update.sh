#!/usr/bin/env bash
# Deploy the images for one commit, and roll back to the running tag if anything fails.
#   ./update.sh <tag> [--no-pull]     (normally through `make update`)
# Steps: pull the new images, run the migrations, restart, wait for every healthcheck.
# If the pull or the migrations fail, nothing was restarted. If the new stack does not
# become healthy, the previous tag is started again. Migrations must stay compatible with
# the previous release (add columns and tables first, drop them a release later), because
# a rollback does not undo them.
set -euo pipefail
cd "$(dirname "$0")"

new=${1:?usage: update.sh <tag> [--no-pull]}
pull=true
[ "${2:-}" = --no-pull ] && pull=false
prev=$(cat .image-tag 2>/dev/null || true)
LOCAL=()
[ -f compose.local.yaml ] && LOCAL=(-f compose.local.yaml)
compose() { docker compose --env-file "${ENV_FILE:-.env}" -f compose.yaml "${LOCAL[@]}" "$@"; }

# Each release is about 2.5 GB of images. After a good deploy, remove this project's
# older release tags; keep the new one, the previous one (rollback) and `local` (dev).
# An image still used by a container is skipped. Older tags can be pulled again from GHCR.
prune_releases() {
  local keep_new=$1 keep_prev=${2:-} registry=${REGISTRY:-ghcr.io/pepper178} ref tag
  echo "== removing older release images (keeping ${keep_new:0:7}${keep_prev:+ and ${keep_prev:0:7}})"
  docker images --format '{{.Repository}}:{{.Tag}}' | grep "^$registry/learn-" | while read -r ref; do
    tag=${ref##*:}
    case $tag in "$keep_new" | "$keep_prev" | local) continue ;; esac
    docker image rm "$ref" >/dev/null 2>&1 && echo "   removed $ref" || true
  done
}

# Preflight: settings each enabled profile needs (see .env.example).
env_val() { grep -E "^$1=" "${ENV_FILE:-.env}" 2>/dev/null | tail -1 | cut -d= -f2-; }
profiles=",${COMPOSE_PROFILES:-$(env_val COMPOSE_PROFILES)},"
need() { [ -n "$(env_val "$1")" ] || { echo "!! $2 needs $1 in ${ENV_FILE:-.env}" >&2; exit 1; }; }
case $profiles in *,tunnel,*) need TUNNEL_TOKEN "profile tunnel" ;; esac
case $profiles in *,backup,*) need BACKUP_DB_PASSWORD "profile backup"
  grep -q '^age1' backup/age-recipients.txt ||
    { echo "!! profile backup needs the owner's age public key in backup/age-recipients.txt" >&2; exit 1; }
  backup_dir=$(env_val BACKUP_DIR); mkdir -p "${backup_dir:-./backups}" ;; esac
case $profiles in *,monitoring,*) need GRAFANA_ADMIN_PASSWORD "profile monitoring"
  need MONITOR_DB_PASSWORD "profile monitoring" ;; esac

if [ "$new" = "$prev" ]; then echo "already on $new"; fi
echo "== deploy $new (running: ${prev:-none})"

if $pull; then
  IMAGE_TAG=$new compose pull --quiet
fi

echo "== migrations"
IMAGE_TAG=$new compose up -d --wait postgres
IMAGE_TAG=$new compose run --rm --no-deps api-migrate

echo "== start"
if IMAGE_TAG=$new compose up -d --wait --wait-timeout 300 --remove-orphans; then
  echo "$new" > .image-tag
  # The admin console signs in through the master realm, reachable only at ADMIN_URL.
  COMPOSE="docker compose --env-file ${ENV_FILE:-.env} -f compose.yaml ${LOCAL[*]}" \
    keycloak/set-admin-url.sh ||
    echo "!! could not set the master realm address; run: make admin-url" >&2
  # Login theme, in-app account deletion (client api-admin), admin events.
  COMPOSE="docker compose --env-file ${ENV_FILE:-.env} -f compose.yaml ${LOCAL[*]}" \
    ENV_FILE=${ENV_FILE:-.env} keycloak/apply-realm.sh ||
    echo "!! could not apply the realm settings; run: make realm-apply" >&2
  echo "== deployed $new"
  prune_releases "$new" "$prev"
  exit 0
fi

echo "!! $new did not become healthy" >&2
compose ps >&2 || true
if [ -z "$prev" ]; then
  echo "!! no previous tag to roll back to" >&2
  exit 1
fi
echo "== rolling back to $prev" >&2
IMAGE_TAG=$prev compose up -d --wait --wait-timeout 300 --remove-orphans
echo "!! rolled back to $prev" >&2
exit 1
