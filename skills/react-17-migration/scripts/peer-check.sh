#!/usr/bin/env bash
# Cross-checks dependency resolution with two package managers, in a scratch copy, so the
# project's lockfile and node_modules are never touched:
#   - npm (default and --strict-peer-deps): ERESOLVE conflicts, what developers on npm 7+ hit;
#   - yarn classic: "incorrect/unmet peer dependency" warnings, a second, independent view.
# Install scripts are disabled (resolution only). Uses the local npm/yarn on purpose: this is a
# resolver check, not a runtime check (the project's Node may bundle npm 6, which ignores peers).
#
# Usage: peer-check.sh <project-dir> <scratch-dir> [--managers npm,yarn] [--package-json <file>]
#   --package-json  check this package.json instead of the project's (e.g. a candidate plan)
# Writes <scratch-dir>/peer-summary.md and per-manager logs.
set -uo pipefail

PROJECT="$(cd "$1" && pwd)"; SCRATCH="$2"; shift 2
MANAGERS="npm,yarn"; PKG_JSON="$PROJECT/package.json"
while [ $# -gt 0 ]; do
  case "$1" in
    --managers) MANAGERS="$2"; shift 2 ;;
    --package-json) PKG_JSON="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
case "$SCRATCH" in "$PROJECT"|"$PROJECT"/*) echo "scratch dir must be outside the project" >&2; exit 2 ;; esac
mkdir -p "$SCRATCH"; SCRATCH="$(cd "$SCRATCH" && pwd)"
SUMMARY="$SCRATCH/peer-summary.md"
echo "# Peer dependency cross-check" > "$SUMMARY"
echo "" >> "$SUMMARY"
echo "package.json: \`$PKG_JSON\` — $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$SUMMARY"

prepare() { # <dir> : copy manifest, lockfiles and registry config (never printed)
  rm -rf "$1"; mkdir -p "$1"
  cp "$PKG_JSON" "$1/package.json"
  for f in package-lock.json npm-shrinkwrap.json yarn.lock .npmrc .yarnrc; do [ -f "$PROJECT/$f" ] && cp "$PROJECT/$f" "$1/"; done
  # Workspaces cannot resolve outside the monorepo: drop the field in the scratch copy.
  node -e 'const f=process.argv[1];const p=require(f);delete p.workspaces;require("fs").writeFileSync(f,JSON.stringify(p,null,2))' "$1/package.json"
}

if [[ ",$MANAGERS," == *",npm,"* ]]; then
  d="$SCRATCH/npm"; prepare "$d"
  npm_run() { # <name> <from-lock|fresh> [flags...]
    local name="$1" mode="$2"; shift 2
    rm -f "$d/package-lock.json"
    [ "$mode" = "from-lock" ] && [ -f "$PROJECT/package-lock.json" ] && cp "$PROJECT/package-lock.json" "$d/"
    ( cd "$d" && npm install --package-lock-only --ignore-scripts --no-audit --no-fund "$@" > "npm-$name.log" 2>&1; echo $? > "npm-$name.exit" )
  }
  # What a developer gets running `npm install` on top of the current lockfile (stale entries included).
  npm_run from-lock from-lock
  # Does the manifest itself resolve? Default peer rules, then strict (every peer mismatch is an error).
  npm_run fresh fresh
  npm_run fresh-strict fresh --strict-peer-deps
  # Always produce a tree, then list every peer range it violates.
  npm_run legacy fresh --legacy-peer-deps
  ( cd "$d" && npm ls --all --package-lock-only > npm-ls.txt 2>&1 )
  {
    echo ""
    echo "## npm $(npm -v)"
    echo ""
    echo "| Run | Meaning | Exit |"
    echo "|-----|---------|------|"
    echo "| from lock | \`npm install\` on top of the project's current lockfile | $(cat "$d/npm-from-lock.exit") |"
    echo "| fresh | the manifest resolves on its own (npm 7+ default peer rules) | $(cat "$d/npm-fresh.exit") |"
    echo "| fresh, --strict-peer-deps | every peer mismatch is an error | $(cat "$d/npm-fresh-strict.exit") |"
    echo ""
    echo "Peer ranges the resolved tree violates (from \`npm ls\` after --legacy-peer-deps):"
    echo ""
    echo '```text'
    grep -oE '"[^"]+" from node_modules/[^ ,]+' "$d/npm-ls.txt" | sed 's|node_modules/||g' | sort -u | head -60
    echo '```'
    for run in from-lock fresh; do
      if [ "$(cat "$d/npm-$run.exit")" != "0" ]; then
        echo ""
        echo "ERESOLVE detail ($run):"
        echo ""
        echo '```text'
        grep -E 'While resolving|Found: |Could not resolve|Conflicting peer|peer [^ ]+@"|from the root project' "$d/npm-$run.log" | sed -E 's/^npm (ERR!|error|warn) *//' | awk '!seen[$0]++' | head -25
        echo '```'
      fi
    done
  } >> "$SUMMARY"
fi

if [[ ",$MANAGERS," == *",yarn,"* ]]; then
  d="$SCRATCH/yarn"; prepare "$d"; rm -f "$d/package-lock.json" "$d/npm-shrinkwrap.json"
  if command -v yarn >/dev/null 2>&1 && yarn -v 2>/dev/null | grep -q '^1\.'; then YARN="yarn"; else YARN="npx -y yarn@1.22.22"; fi
  ( cd "$d" && $YARN install --ignore-scripts --non-interactive --no-progress --ignore-engines > yarn.log 2>&1; echo $? > yarn.exit )
  {
    echo ""
    echo "## yarn classic ($( cd "$d" && $YARN -v 2>/dev/null | tail -1))"
    echo ""
    echo "- install: exit $(cat "$d/yarn.exit")"
    echo "- peer warnings: $(grep -ciE 'incorrect peer dependency|unmet peer dependency' "$d/yarn.log")"
    echo ""
    echo '```text'
    grep -E 'incorrect peer dependency|unmet peer dependency|error ' "$d/yarn.log" | sed 's/^warning //' | awk '!seen[$0]++' | head -80
    echo '```'
  } >> "$SUMMARY"
fi

echo "" >> "$SUMMARY"
echo "Logs: \`$SCRATCH\`" >> "$SUMMARY"
cat "$SUMMARY"
