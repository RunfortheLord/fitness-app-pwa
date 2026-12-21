#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test -f package-lock.json
npm ci --no-audit --no-fund
node_modules/.bin/playwright install chromium webkit
