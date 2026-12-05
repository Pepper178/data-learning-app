#!/usr/bin/env bash
# Lighthouse against the local production build, using the Chromium bundled in the
# Playwright image. Fails if accessibility < 95 or performance < 90.
#   scripts/lighthouse-docker.sh [path]   (default /de)
set -euo pipefail
cd "$(dirname "$0")/.."

PAGE="${1:-/de}"
PW_VERSION=$(node -p "require('./web/node_modules/@playwright/test/package.json').version")
IMAGE="mcr.microsoft.com/playwright:v${PW_VERSION}-noble"
PORT=4173
OUT=web/lighthouse
mkdir -p "$OUT"

pnpm --filter web build >/dev/null
pnpm --filter web exec vite preview --port "$PORT" --strictPort >/dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 50); do curl -fs "http://localhost:$PORT" >/dev/null && break; sleep 0.2; done

docker run --rm --network host --ipc host \
  --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:/work" -w /work/web \
  "$IMAGE" bash -c '
    export CHROME_PATH=$(ls -d /ms-playwright/chromium-*/chrome-linux*/chrome | head -1)
    node node_modules/lighthouse/cli/index.js "http://localhost:'"$PORT$PAGE"'" \
      --quiet --chrome-flags="--headless=new --no-sandbox" \
      --only-categories=performance,accessibility,best-practices,seo \
      --output=json --output=html --output-path=lighthouse/report'

node -e '
  const r = require("./'"$OUT"'/report.report.json")
  const s = Object.fromEntries(Object.entries(r.categories).map(([k, v]) => [k, Math.round(v.score * 100)]))
  console.log(JSON.stringify(s))
  if (s.accessibility < 95 || s.performance < 90) { console.error("Below target (a11y >= 95, perf >= 90)"); process.exit(1) }
'
