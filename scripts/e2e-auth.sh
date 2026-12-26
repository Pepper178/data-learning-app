#!/usr/bin/env bash
# End-to-end sign-in tests against the full local stack (Caddy, Keycloak, API,
# Postgres) on http://localhost:8080:
#   1. builds the images (the web app is built into Caddy's) and starts the dev stack
#      (deploy/.env.e2e, created with random local passwords on first run),
#   2. checks that Keycloak's admin paths are unreachable through the edge network
#      (where Cloudflare Tunnel traffic arrives),
#   3. creates a password test user and runs the Playwright `auth` project.
#   scripts/e2e-auth.sh [--down] [playwright args...]
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE=deploy/.env.e2e
# Own subnets, so the local stack can run next to prod on the same machine.
export NET_INTERNAL=172.30.251 NET_EDGE=172.31.251
# No IdP hint: the test signs in with a Keycloak password user, not GitHub.
export VITE_SIGNIN_IDP=
COMPOSE=(docker compose --env-file "$ENV_FILE" -f deploy/compose.yaml -f deploy/compose.build.yaml
  -f deploy/compose.dev.yaml)
down=false
if [ "${1:-}" = --down ]; then down=true; shift; fi

if [ ! -f "$ENV_FILE" ]; then
  rnd() { openssl rand -hex 16; }
  cat > "$ENV_FILE" <<ENV
# Local end-to-end stack only (scripts/e2e-auth.sh). Not for the VM.
DOMAIN=localhost
PUBLIC_URL=http://localhost:8080
DEV_URL=http://localhost:8080
ADMIN_URL=http://127.0.0.1:8080
POSTGRES_PASSWORD=$(rnd)
APP_DB_PASSWORD=$(rnd)
KEYCLOAK_DB_PASSWORD=$(rnd)
KEYCLOAK_ADMIN_USER=admin
KEYCLOAK_ADMIN_PASSWORD=$(rnd)
ENV
fi
# In-app account deletion needs the API's Keycloak client secret (added for older files).
grep -q '^KC_API_ADMIN_SECRET=' "$ENV_FILE" ||
  echo "KC_API_ADMIN_SECRET=$(openssl rand -hex 32)" >> "$ENV_FILE"

"${COMPOSE[@]}" up -d --build --wait
if $down; then trap '"${COMPOSE[@]}" down -v' EXIT; fi
COMPOSE="${COMPOSE[*]}" ENV_FILE=$ENV_FILE deploy/keycloak/apply-realm.sh

echo "== Keycloak admin through the edge network (expect 404)"
edge_net=$(docker inspect learn-dev-caddy-1 --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' |
  tr ' ' '\n' | grep '_edge$')
fail=0
for path in /auth/admin/ /auth/admin/master/console/ /auth/admin/realms/learn/users \
  /auth/realms/master/protocol/openid-connect/token /auth/metrics /auth/health/ready; do
  code=$(docker run --rm --network "$edge_net" curlimages/curl:8.17.0 \
    -s -o /dev/null -w '%{http_code}' "http://caddy:8080$path")
  echo "$path -> $code"
  case $code in 403 | 404) ;; *) fail=1 ;; esac
done
if [ $fail -ne 0 ]; then echo "STOP: a Keycloak admin path is reachable from the edge" >&2; exit 1; fi

# F-01: behind the tunnel, each visitor must get their own per-IP rate-limit bucket,
# and X-Forwarded-For sent by the visitor must not change it. Requests come from
# cloudflared's address (NET_EDGE.20) with Cloudflare's CF-Connecting-IP header.
echo "== Per-IP rate limit behind the tunnel (F-01)"
limit_check=$(docker run --rm --network "$edge_net" --ip "$NET_EDGE.20" --entrypoint sh \
  curlimages/curl:8.17.0 -c '
  c() { curl -s -o /dev/null -w "%{http_code}" -H "CF-Connecting-IP: $1" ${2:+-H "X-Forwarded-For: $2"} \
    http://caddy:8080/api/healthz; }
  a=198.18.$((RANDOM % 250)).$((RANDOM % 250)); b=198.19.$((RANDOM % 250)).$((RANDOM % 250))
  for i in $(seq 1 310); do last=$(c "$a"); done
  echo "$last $(c "$a" 203.0.113.9) $(c "$b")"')
echo "client A after 310 requests, A with forged X-Forwarded-For, client B: $limit_check"
if [ "$limit_check" != "429 429 200" ]; then
  echo "STOP: per-IP rate limit is shared between visitors or bypassable (want 429 429 200)" >&2
  exit 1
fi

# F-07: no CORS on Keycloak (same origin as the app); Keycloak itself reflects any Origin.
echo "== No CORS on Keycloak or the API (F-07)"
for path in /auth/realms/learn /auth/realms/learn/.well-known/openid-configuration \
  /auth/realms/learn/protocol/openid-connect/certs /auth/realms/learn/protocol/openid-connect/userinfo \
  /api/healthz; do
  if curl -s -D - -o /dev/null -H "Origin: https://evil.example" "http://localhost:8080$path" |
    grep -qi '^access-control-allow'; then
    echo "STOP: $path sends CORS headers to a foreign origin" >&2
    exit 1
  fi
  echo "$path: no CORS headers"
done

# F-11: sign-in returns only to the three pages that finish it.
echo "== Sign-in return addresses (F-11)"
auth="http://localhost:8080/auth/realms/learn/protocol/openid-connect/auth?client_id=web"
auth="$auth&response_type=code&scope=openid&code_challenge_method=S256"
auth="$auth&code_challenge=$(printf 'a%.0s' $(seq 43))"
back() { curl -s -o /dev/null -w '%{http_code}' -G --data-urlencode "redirect_uri=$1" "$auth"; }
for page in signin-popup signin-callback silent-renew; do
  code=$(back "http://localhost:8080/$page")
  case $code in 200 | 302 | 303) ;; *) echo "STOP: /$page refused ($code)" >&2; exit 1 ;; esac
done
for uri in http://localhost:8080/ http://localhost:8080/de "http://localhost:8080/signin-popup?x=1" \
  https://evil.example/signin-popup; do
  code=$(back "$uri")
  if [ "$code" != 400 ]; then echo "STOP: $uri accepted ($code)" >&2; exit 1; fi
done
echo "only the three sign-in pages are accepted"

echo "== Public address filled in by Caddy (canonical, Open Graph, sitemap, robots)"
base=http://localhost:8080
check() { if ! grep -qF -- "$2" <<<"$1"; then echo "STOP: expected '$2'" >&2; exit 1; fi; }
check "$(curl -s "$base/ops")" "<link rel=\"canonical\" href=\"$base/ops\" />"
check "$(curl -s "$base/l/de6-spark/05-data-skew")" "content=\"$base/og/de.png\""
check "$(curl -s "$base/sitemap.xml")" "<loc>$base/de</loc>"
check "$(curl -s "$base/robots.txt")" "Sitemap: $base/sitemap.xml"
# A path with markup must stay URL-encoded in the canonical link.
page=$(curl -s "$base/x%22%3E%3Cscript%3E")
check "$page" "href=\"$base/x%22%3E%3Cscript%3E\""
if grep -q '<script>' <<<"$page" || grep -q '{{' <<<"$page"; then
  echo "STOP: template output not escaped or not rendered" >&2
  exit 1
fi
echo "template checks passed"

pass=$(openssl rand -hex 12)
make -s -C deploy test-user ENV_FILE=.env.e2e TEST_USER=e2e TEST_PASS="$pass" 2>/dev/null

# A fresh account per run: remove the API user left by an earlier run.
"${COMPOSE[@]}" exec -T postgres psql -q -U postgres -d app \
  -c "DELETE FROM users WHERE email = 'e2e@example.test'" >/dev/null

PW_VERSION=$(node -p "require('./web/node_modules/@playwright/test/package.json').version")
docker run --rm --network host --ipc host \
  --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e AUTH_E2E=1 -e E2E_USER=e2e -e E2E_PASS="$pass" \
  -v "$PWD:/work" -w /work/web \
  "mcr.microsoft.com/playwright:v${PW_VERSION}-noble" \
  node node_modules/@playwright/test/cli.js test --project auth "$@"
