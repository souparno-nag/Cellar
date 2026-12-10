#!/usr/bin/env bash
# Fetch a small random Enron sample for the manual gate (Requirement 22).
#
# Downloads 10 random nuix/*.xls files between 30 KB and 300 KB from SheetJS/enron_xls
# into data/enron/ (gitignored), one file at a time, without cloning the repository.
# Appends each file's source path and SHA-256 to docs/enron-gate-files.txt (it never
# overwrites existing entries, and never re-picks a file already listed), then imports
# each with the built CLI and records its formula count and Parse_Coverage, or the error.
# Stores go to a temp directory and are deleted afterwards.
#
# Needs: gh (authenticated) or curl, jq, shuf, sha256sum, and `npm run build` first.
# It does not pick the three gate files; that is left to the user.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$ROOT/data/enron"
LOG="$ROOT/docs/enron-gate-files.txt"
CLI="$ROOT/dist/cli/index.js"
TREE_URL="repos/SheetJS/enron_xls/git/trees/master?recursive=1"
RAW_BASE="https://raw.githubusercontent.com/SheetJS/enron_xls/master"

for tool in jq shuf sha256sum curl node; do
  command -v "$tool" >/dev/null || { echo "missing required tool: $tool" >&2; exit 1; }
done
[ -f "$CLI" ] || { echo "built CLI not found at $CLI; run npm run build first" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT_DIR"

# List blobs. Prefer gh; fall back to the public REST API when gh is missing or unauthenticated.
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  gh api "$TREE_URL" > "$TMP/tree.json"
else
  echo "gh unavailable or unauthenticated; using the public GitHub REST API" >&2
  curl -sSfL "https://api.github.com/$TREE_URL" > "$TMP/tree.json"
fi

jq -r '.tree[]
  | select(.type == "blob" and (.path | test("^nuix/.*\\.xls$")) and .size >= 30720 and .size <= 307200)
  | .path' "$TMP/tree.json" > "$TMP/candidates.txt"
# Skip files already listed in the log, so repeated runs add new files.
: > "$TMP/listed.txt"
[ -f "$LOG" ] && grep -v '^#' "$LOG" | cut -f1 > "$TMP/listed.txt" || true
grep -vxFf "$TMP/listed.txt" "$TMP/candidates.txt" | shuf -n 10 > "$TMP/picked.txt"

[ -s "$TMP/picked.txt" ] || { echo "no candidate files found in the tree listing" >&2; exit 1; }

if [ ! -s "$LOG" ]; then
  {
    echo "# Enron gate sample: SheetJS/enron_xls, nuix/*.xls, 30-300 KB, random files, fetched in batches of 10."
    echo "# Files live in data/enron/ (not committed). Re-fetch a file from $RAW_BASE/<source_path> and check its SHA-256."
    echo "# The user picks the three gate files."
    printf '# source_path\tsha256\timport_result\n'
  } > "$LOG"
fi
echo "# Batch fetched $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/fetch-enron-gate.sh" >> "$LOG"

while IFS= read -r path; do
  file="$OUT_DIR/$(basename "$path")"
  # URL-encode the path, keeping the slashes.
  encoded="$(printf '%s' "$path" | jq -sRr '@uri' | sed 's/%2F/\//g')"
  curl -sSfL -o "$file" "$RAW_BASE/$encoded"
  sum="$(sha256sum "$file" | cut -d' ' -f1)"

  store="$TMP/import.rl"
  rm -f "$store"
  if result="$(node "$CLI" import "$file" -o "$store" 2>&1)"; then
    formulas="$(printf '%s\n' "$result" | sed -n 's/^ *formulas: *//p' | head -n1)"
    coverage="$(printf '%s\n' "$result" | sed -n 's/^ *parse coverage: *//p' | head -n1)"
    status="ok; formulas=${formulas:-?}; parse_coverage=${coverage:-?}"
  else
    status="IMPORT ERROR: $(printf '%s' "$result" | tr '\n\t' '  ' | cut -c1-300)"
  fi
  rm -f "$store"
  printf '%s\t%s\t%s\n' "$path" "$sum" "$status" >> "$LOG"
  echo "$path: $status"
done < "$TMP/picked.txt"

echo "Wrote $LOG"
