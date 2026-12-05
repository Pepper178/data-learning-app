#!/usr/bin/env bash
# Runs the Playwright end-to-end tests inside the official Playwright image, for
# machines that lack Chromium's system libraries. The production build is served
# on the host; the container reaches it over host networking.
#   scripts/e2e-docker.sh [playwright args...]
set -euo pipefail
cd "$(dirname "$0")/.."

PW_VERSION=$(node -p "require('./web/node_modules/@playwright/test/package.json').version")
IMAGE="mcr.microsoft.com/playwright:v${PW_VERSION}-noble"
PORT=4173

pnpm --filter web build >/dev/null
pnpm --filter web exec vite preview --port "$PORT" --strictPort >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 50); do curl -fs "http://localhost:$PORT" >/dev/null && break; sleep 0.2; done

docker run --rm --network host --ipc host \
  --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:/work" -w /work/web \
  "$IMAGE" node node_modules/@playwright/test/cli.js test "$@"
