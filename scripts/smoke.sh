#!/usr/bin/env bash
# Smoke test: proves a clean clone builds, imports the lemonade sample and
# reports exactly the six planted findings. Needs Node 18+ and no secrets.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

TMP="$(mktemp -d)"
STEP="start"

step() {
  STEP="$1"
  echo "== $STEP"
}

trap 'echo "FAILED at step: $STEP" >&2' ERR
trap 'rm -rf "$TMP"' EXIT

step "node version"
node --version
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "Node 18 or later is required" >&2
  false
fi

step "api key check"
# Reads variable names only, never values.
FOUND="$(env | cut -d= -f1 | grep -iE 'api[_-]?key' || true)"
if [ -z "$FOUND" ]; then
  echo "api key environment variables: none"
else
  echo "api key environment variables: $(echo "$FOUND" | tr '\n' ' ')"
fi

step "npm ci"
npm ci

step "npm run build"
npm run build

step "import"
node dist/cli/index.js import samples/lemonade.xlsx -o "$TMP/lemonade.rl"

step "smells"
node dist/cli/index.js smells "$TMP/lemonade.rl" --json > "$TMP/findings.json"

step "answer key"
node scripts/smoke-check.mjs samples/lemonade.errors.md "$TMP/findings.json"

step "done"
echo "smoke test passed"
