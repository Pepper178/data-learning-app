#!/usr/bin/env bash
# Create (or reset) a password user in realm `learn` for local end-to-end tests.
# Dev only: refuses to run when PUBLIC_URL is https, i.e. on the public VM.
# Usage: COMPOSE="docker compose ..." create-test-user.sh <username> <password>
set -euo pipefail

user=${1:?username}
password=${2:?password}
compose=${COMPOSE:?set COMPOSE to the docker compose command}

public_url=$($compose exec -T keycloak printenv PUBLIC_URL)
case $public_url in
  http://localhost:* | http://127.0.0.1:*) ;;
  *) echo "refusing: PUBLIC_URL=$public_url is not a local dev URL" >&2; exit 1 ;;
esac

# kcadm keeps its session in a config file; the root filesystem is read-only.
kc() { $compose exec -T keycloak /opt/keycloak/bin/kcadm.sh "$@" --config /tmp/kcadm.config; }

$compose exec -T keycloak sh -c \
  '/opt/keycloak/bin/kcadm.sh config credentials --config /tmp/kcadm.config \
     --server http://127.0.0.1:8080/auth --realm master \
     --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD"' >/dev/null

id=$(kc get users -r learn -q exact=true -q "username=$user" --fields id --format csv --noquotes)
if [ -z "$id" ]; then
  kc create users -r learn -s "username=$user" -s enabled=true -s emailVerified=true \
    -s "email=$user@example.test" -s "firstName=Test" -s "lastName=$user" >/dev/null
  id=$(kc get users -r learn -q exact=true -q "username=$user" --fields id --format csv --noquotes)
fi
kc set-password -r learn --userid "$id" --new-password "$password" >/dev/null
echo "test user $user ready"
