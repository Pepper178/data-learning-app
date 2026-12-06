#!/usr/bin/env bash
# Point Keycloak's master realm (the admin console's sign-in) at the admin address,
# KC_HOSTNAME_ADMIN (= ADMIN_URL/auth). Caddy blocks the master realm on the public URL,
# so without this the admin console times out on its third-party cookie check.
# Idempotent; `update.sh` runs it after every deploy. Realm `learn` is not touched.
# Usage: COMPOSE="docker compose ..." set-admin-url.sh
set -euo pipefail
compose=${COMPOSE:?set COMPOSE to the docker compose command}

# kcadm keeps its session in a config file; the root filesystem is read-only.
$compose exec -T keycloak sh -c '
  set -e
  cfg=/tmp/kcadm-admin-url.config
  trap "rm -f $cfg" EXIT
  /opt/keycloak/bin/kcadm.sh config credentials --config $cfg \
    --server http://127.0.0.1:8080/auth --realm master \
    --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD" >/dev/null
  /opt/keycloak/bin/kcadm.sh update realms/master --config $cfg \
    -s "attributes.frontendUrl=$KC_HOSTNAME_ADMIN"
  echo "master realm address: $KC_HOSTNAME_ADMIN"
'
