#!/usr/bin/env bash
# Runs the Playwright end-to-end tests inside the official Playwright image, for
# machines that lack Chromium's system libraries. The production build and the dev
# server (for the /dev/visuals gallery) run on the host; the container reaches
# them over host networking.
#   scripts/e2e-docker.sh [playwright args...]
set -euo pipefail
cd "$(dirname "$0")/.."

PW_VERSION=$(node -p "require('./web/node_modules/@playwright/test/package.json').version")
IMAGE="mcr.microsoft.com/playwright:v${PW_VERSION}-noble"
# E2E_SLOT=1, 2, … shifts the ports, so runs in different worktrees do not collide.
SLOT="${E2E_SLOT:-0}"
PORT=$((4173 + SLOT * 10))
DEV_PORT=$((5174 + SLOT * 10))
FINAL_PORT=$((4175 + SLOT * 10))

pnpm --filter web build >/dev/null
pnpm --filter web exec vite preview --port "$PORT" --strictPort >/dev/null 2>&1 &
server=$!
pnpm --filter web exec vite --port "$DEV_PORT" --strictPort >/dev/null 2>&1 &
dev=$!
# The final-test build reads a fixture bank (web/e2e/fixtures/final-content.ts).
(cd web && node e2e/fixtures/final-content.ts e2e/.final-content >/dev/null &&
  CONTENT_DIR=e2e/.final-content pnpm exec vite build --outDir dist-final >/dev/null)
pnpm --filter web exec vite preview --outDir dist-final --port "$FINAL_PORT" --strictPort \
  --bypass-lock >/dev/null 2>&1 &
final=$!
trap 'kill $server $dev $final 2>/dev/null || true' EXIT
for url in "http://localhost:$PORT" "http://localhost:$DEV_PORT/dev/visuals" \
  "http://localhost:$FINAL_PORT"; do
  for _ in $(seq 100); do curl -fs "$url" >/dev/null && break; sleep 0.2; done
done

docker run --rm --network host --ipc host \
  --user "$(id -u):$(id -g)" -e HOME=/tmp -e E2E_SLOT="$SLOT" \
  -v "$PWD:/work" -w /work/web \
  "$IMAGE" node node_modules/@playwright/test/cli.js test "$@"
