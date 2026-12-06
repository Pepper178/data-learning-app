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
  echo "== deployed $new"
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
