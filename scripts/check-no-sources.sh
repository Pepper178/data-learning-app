#!/usr/bin/env bash
# Fails if any source material (PDF, EPUB, or a sources/ directory) is tracked or staged.
# Hard rule 1: source books never go in Git.
set -euo pipefail
bad=$(git ls-files --cached | grep -Ei '\.(pdf|epub)$|(^|/)sources/' || true)
if [[ -n "$bad" ]]; then
  echo "Source material must not be committed (keep it in ~/learning-sources/):" >&2
  echo "$bad" >&2
  exit 1
fi
