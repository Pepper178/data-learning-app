#!/usr/bin/env bash
# Renders web/public/og/*.png (share images) with the Playwright image that matches the lockfile.
set -euo pipefail
cd "$(dirname "$0")/.."
PW_VERSION=$(node -p "require('./web/node_modules/@playwright/test/package.json').version")
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/work" -w /work/web \
  "mcr.microsoft.com/playwright:v${PW_VERSION}-noble" node scripts/og-images.mjs
