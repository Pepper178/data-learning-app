#!/usr/bin/env bash
# Settings for realm `learn` that the first-start import cannot change later. Idempotent;
# `update.sh` runs it after every deploy (and `make realm-apply` by hand):
#   - the login pages use the app's look (theme `learn`, built into the image),
#   - admin events are recorded, so every user change through the admin API is logged,
#   - Keycloak's own "delete account" page is off: the app deletes accounts itself,
#   - the confidential client `api-admin` exists with the secret KC_API_ADMIN_SECRET
#     (from the env file) and only the realm-management role `manage-users`. The API uses
#     it to delete a learner's Keycloak user. Without the secret this step is skipped.
# The secret goes to the container on stdin, never on a command line or in its env.
# Usage: COMPOSE="docker compose ..." ENV_FILE=.env apply-realm.sh
set -euo pipefail
compose=${COMPOSE:?set COMPOSE to the docker compose command}
env_file=${ENV_FILE:-.env}
secret=$(grep -E '^KC_API_ADMIN_SECRET=' "$env_file" 2>/dev/null | tail -1 | cut -d= -f2- || true)
case $secret in *[!A-Za-z0-9_-]*)
  echo "!! KC_API_ADMIN_SECRET may hold only letters, digits, - and _ (openssl rand -hex 32)" >&2
  exit 1 ;; esac

printf '%s\n' "$secret" | $compose exec -T keycloak sh -c '
  set -eu
  umask 077
  IFS= read -r secret || true
  cfg=/tmp/kcadm-realm.config
  client=/tmp/kc-api-admin.json
  trap "rm -f $cfg $client" EXIT
  kc() { /opt/keycloak/bin/kcadm.sh "$@" --config $cfg; }
  kc config credentials --server http://127.0.0.1:8080/auth --realm master \
    --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD" >/dev/null

  kc update realms/learn -s loginTheme=learn -s adminEventsEnabled=true \
    -s adminEventsDetailsEnabled=false
  kc update authentication/required-actions/delete_account -r learn -s enabled=false
  echo "realm learn: theme learn, admin events on, Keycloak delete page off"

  # Sign-in may return only to the pages that finish it (web/src/auth/oidc.ts), and on
  # the public site never to the development address.
  uris= outs= origins= sep= osep=
  for base in "$PUBLIC_URL" "$DEV_URL"; do
    case $PUBLIC_URL in https://*) [ "$base" = "$PUBLIC_URL" ] || continue ;; esac
    case ",$origins," in *",\"$base\","*) continue ;; esac
    for page in signin-callback signin-popup silent-renew; do
      uris="$uris$sep\"$base/$page\""; sep=,
    done
    origins="$origins${origins:+,}\"$base\""
    outs="$outs$osep$base/"; osep="##"
  done
  web=$(kc get clients -r learn -q clientId=web --fields id --format csv --noquotes)
  kc update "clients/$web" -r learn -s "redirectUris=[$uris]" -s "webOrigins=[$origins]" \
    -s "attributes.\"post.logout.redirect.uris\"=$outs"
  echo "client web: sign-in returns to $uris"

  if [ -z "$secret" ]; then
    echo "!! KC_API_ADMIN_SECRET is not set: in-app account deletion stays off" >&2
    exit 0
  fi
  cat > $client <<JSON
{"clientId": "api-admin", "name": "API: deletes learner sign-ins", "enabled": true,
 "protocol": "openid-connect", "publicClient": false, "clientAuthenticatorType": "client-secret",
 "secret": "$secret", "serviceAccountsEnabled": true, "standardFlowEnabled": false,
 "implicitFlowEnabled": false, "directAccessGrantsEnabled": false,
 "frontchannelLogout": false, "fullScopeAllowed": false}
JSON
  id=$(kc get clients -r learn -q clientId=api-admin --fields id --format csv --noquotes)
  if [ -n "$id" ]; then kc update "clients/$id" -r learn -f $client
  else kc create clients -r learn -f $client >/dev/null; fi
  [ -n "$id" ] || id=$(kc get clients -r learn -q clientId=api-admin --fields id --format csv --noquotes)
  # Role, and the same role as the only one its tokens may carry (no full scope).
  kc add-roles -r learn --uusername service-account-api-admin \
    --cclientid realm-management --rolename manage-users
  rm_id=$(kc get clients -r learn -q clientId=realm-management --fields id --format csv --noquotes)
  role=$(kc get "clients/$rm_id/roles/manage-users" -r learn --fields id,name)
  kc create "clients/$id/scope-mappings/clients/$rm_id" -r learn -b "[$role]"
  # Keycloak 26.8.2+: the admin REST API accepts only tokens with scope kc-admin-api.
  scope=$(kc get client-scopes -r learn --fields id,name --format csv --noquotes |
    sed -n "s/^\([^,]*\),kc-admin-api\$/\1/p")
  [ -n "$scope" ] || { echo "!! client scope kc-admin-api not found" >&2; exit 1; }
  kc update "clients/$id/default-client-scopes/$scope" -r learn
  echo "client api-admin: secret set, role manage-users"
'
