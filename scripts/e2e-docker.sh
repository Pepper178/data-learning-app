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
PORT=4173
DEV_PORT=5174

pnpm --filter web build >/dev/null
pnpm --filter web exec vite preview --port "$PORT" --strictPort >/dev/null 2>&1 &
server=$!
pnpm --filter web exec vite --port "$DEV_PORT" --strictPort >/dev/null 2>&1 &
dev=$!
trap 'kill $server $dev 2>/dev/null || true' EXIT
for url in "http://localhost:$PORT" "http://localhost:$DEV_PORT/dev/visuals"; do
  for _ in $(seq 100); do curl -fs "$url" >/dev/null && break; sleep 0.2; done
done

docker run --rm --network host --ipc host \
  --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:/work" -w /work/web \
  "$IMAGE" node node_modules/@playwright/test/cli.js test "$@"
