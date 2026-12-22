#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
name=${1:?Provide a short task name}
[[ "$name" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || exit 2
[[ -z "$(git status --porcelain)" ]] || { echo "Preserve outstanding work first." >&2; exit 1; }
git fetch origin refs/heads/dev:refs/remotes/origin/dev
git switch --no-track -c "task/$name" origin/dev
git log -1 --oneline
