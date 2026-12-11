#!/usr/bin/env bash
# Fetch the Enron corpus sample for `cellar stats` (Requirements 3.8 to 3.12).
#
# Lists nuix/*.xls blobs of 10 KB to 300 KB in SheetJS/enron_xls, drops paths already in
# docs/enron-gate-files.txt or docs/enron-corpus-files.txt, counts the files already in
# data/enron/ that were imported with formulas above 0, and downloads random candidates
# one at a time until that count reaches TARGET (40, inside the 30 to 50 range). Each file is
# imported with the built CLI into a temp store; a file with no formulas or an import error
# is deleted again. Stops at the target or after MAX_DOWNLOADS downloads.
# Appends `source_path<TAB>sha256<TAB>status` lines to docs/enron-corpus-files.txt, never
# overwriting earlier entries. Files in data/enron/ are gitignored and never staged.
# Fewer than 30 kept files prints the count and exits 0, so the cut to 15 can be taken.
#
# Needs: gh (authenticated) or curl, jq, shuf, sha256sum, node, and `npm run build` first.
set -euo pipefail

TARGET=40
MAX_DOWNLOADS=150

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="$ROOT/data/enron"
GATE_LOG="$ROOT/docs/enron-gate-files.txt"
LOG="$ROOT/docs/enron-corpus-files.txt"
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
  | select(.type == "blob" and (.path | test("^nuix/.*\\.xls$")) and .size >= 10240 and .size <= 307200)
  | .path' "$TMP/tree.json" > "$TMP/candidates.txt"

# Paths already listed in either log are never picked again.
: > "$TMP/listed.txt"
for f in "$GATE_LOG" "$LOG"; do
  if [ -f "$f" ]; then grep -v '^#' "$f" | cut -f1 >> "$TMP/listed.txt" || true; fi
done
grep -vxFf "$TMP/listed.txt" "$TMP/candidates.txt" | shuf > "$TMP/picked.txt" || true

# Files already in data/enron/ that imported with formulas above 0, from either log.
kept=0
: > "$TMP/ok.txt"
for f in "$GATE_LOG" "$LOG"; do
  if [ -f "$f" ]; then
    grep -v '^#' "$f" | awk -F'\t' '$3 ~ /^ok; formulas=[1-9][0-9]*;/ { print $1 }' >> "$TMP/ok.txt" || true
  fi
done
while IFS= read -r path; do
  [ -n "$path" ] && [ -f "$OUT_DIR/$(basename "$path")" ] && kept=$((kept + 1))
done < <(sort -u "$TMP/ok.txt")
echo "already kept: $kept (target $TARGET)"

if [ ! -s "$LOG" ]; then
  {
    echo "# Enron corpus sample: SheetJS/enron_xls, nuix/*.xls, 10-300 KB, random files with formulas above 0."
    echo "# Files live in data/enron/ (not committed). Re-fetch a file from $RAW_BASE/<source_path> and check its SHA-256."
    printf '# source_path\tsha256\tstatus\n'
  } > "$LOG"
fi
echo "# Batch fetched $(date -u +%Y-%m-%dT%H:%M:%SZ) by scripts/fetch-enron-corpus.sh" >> "$LOG"

downloads=0
while [ "$kept" -lt "$TARGET" ] && [ "$downloads" -lt "$MAX_DOWNLOADS" ] && IFS= read -r path; do
  downloads=$((downloads + 1))
  file="$OUT_DIR/$(basename "$path")"
  # URL-encode the path, keeping the slashes.
  encoded="$(printf '%s' "$path" | jq -sRr '@uri' | sed 's/%2F/\//g')"
  if ! curl -sSfL -o "$file" "$RAW_BASE/$encoded"; then
    rm -f "$file"
    echo "$path: download failed" >&2
    continue
  fi
  sum="$(sha256sum "$file" | cut -d' ' -f1)"

  store="$TMP/import.rl"
  rm -f "$store"
  keep=0
  if result="$(node "$CLI" import "$file" -o "$store" 2>&1)"; then
    formulas="$(printf '%s\n' "$result" | sed -n 's/^ *formulas: *//p' | head -n1)"
    coverage="$(printf '%s\n' "$result" | sed -n 's/^ *parse coverage: *//p' | head -n1)"
    if [[ "${formulas:-}" =~ ^[0-9]+$ ]] && [ "$formulas" -gt 0 ]; then
      status="ok; formulas=${formulas}; parse_coverage=${coverage:-?}"
      keep=1
    else
      status="skipped; formulas=0"
    fi
  else
    status="skipped; import error: $(printf '%s' "$result" | tr '\n\t' '  ' | cut -c1-200)"
  fi
  rm -f "$store"
  if [ "$keep" -eq 1 ]; then
    kept=$((kept + 1))
  else
    rm -f "$file"
  fi
  printf '%s\t%s\t%s\n' "$path" "$sum" "$status" >> "$LOG"
  echo "$path: $status"
done < "$TMP/picked.txt"

echo "Wrote $LOG"
echo "Kept $kept workbooks with formulas in data/enron/ after $downloads downloads"
