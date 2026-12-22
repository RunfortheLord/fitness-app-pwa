#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]]; then
  echo "Select Node 24 before running cloud setup." >&2
  exit 1
fi
test -s package-lock.json
npm ci --prefer-offline --no-audit --no-fund
if [[ "${1:-}" != --unit-only || "${CI:-}" == true ]]; then
  node_modules/.bin/playwright install chromium webkit
fi
