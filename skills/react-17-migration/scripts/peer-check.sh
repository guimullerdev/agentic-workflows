#!/usr/bin/env bash
# Cross-checks dependency resolution with several package managers, in a scratch copy, so the
# project's lockfile and node_modules are never touched. Install scripts are disabled (resolution
# only). It uses the local, modern managers on purpose: this is a resolver check, not a runtime
# check (the project's Node may bundle npm 6, which ignores peers).
#   - npm: from the current lockfile, fresh, fresh --strict-peer-deps, and the peer ranges the
#     resolved tree violates. What developers on npm 7+ hit (ERESOLVE).
#   - yarn: classic ("incorrect peer dependency" warnings) or berry (YN0060, explain peer-requirements),
#     following the project. Peer mismatches are warnings in both, never fatal.
#   - pnpm (when the project uses it, or asked): default and strict-peer-dependencies.
#
# Usage: peer-check.sh <project-dir> <scratch-dir> [--managers npm,yarn,pnpm] [--package-json <file>] [--root <dir>]
#   --package-json  check this package.json instead of the project's (e.g. a candidate plan)
#   --root          folder with the lockfile (monorepo); default: walk up to the first lockfile.
#                   In a monorepo package only fresh resolutions run, and workspace:/file:/link:
#                   dependencies are left out of the scratch copy (listed in the summary).
# Writes <scratch-dir>/peer-summary.md and per-manager logs.
set -uo pipefail

PROJECT="$(cd "$1" && pwd)"; SCRATCH="$2"; shift 2
MANAGERS=""; PKG_JSON="$PROJECT/package.json"; ROOT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --managers) MANAGERS="$2"; shift 2 ;;
    --package-json) PKG_JSON="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"; shift 2 ;;
    --root) ROOT="$(cd "$2" && pwd)"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
case "$SCRATCH" in "$PROJECT"|"$PROJECT"/*) echo "scratch dir must be outside the project" >&2; exit 2 ;; esac
mkdir -p "$SCRATCH"; SCRATCH="$(cd "$SCRATCH" && pwd)"

has_lock() { [ -f "$1/package-lock.json" ] || [ -f "$1/npm-shrinkwrap.json" ] || [ -f "$1/yarn.lock" ] || [ -f "$1/pnpm-lock.yaml" ]; }
if [ -z "$ROOT" ]; then
  top="$(git -C "$PROJECT" rev-parse --show-toplevel 2>/dev/null || echo /)"; d="$PROJECT"
  while :; do
    if has_lock "$d"; then ROOT="$d"; break; fi
    if [ "$d" = "$top" ] || [ "$d" = "/" ]; then ROOT="$PROJECT"; break; fi
    d="$(dirname "$d")"
  done
fi
MONO=0; [ "$ROOT" != "$PROJECT" ] && MONO=1
if [ -z "$MANAGERS" ]; then MANAGERS="npm,yarn"; [ -f "$ROOT/pnpm-lock.yaml" ] && MANAGERS="$MANAGERS,pnpm"; fi
BERRY=0; [ -f "$ROOT/.yarnrc.yml" ] && BERRY=1
pm_field="$(node -e 'try{process.stdout.write(require(process.argv[1]).packageManager||"")}catch(e){}' "$ROOT/package.json")"

SUMMARY="$SCRATCH/peer-summary.md"
{
  echo "# Peer dependency cross-check"
  echo ""
  echo "package.json: \`$PKG_JSON\` — $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  [ "$MONO" = 1 ] && echo "" && echo "Monorepo package (lockfile in \`$ROOT\`): fresh resolutions only."
} > "$SUMMARY"

prepare() { # <dir> : manifest, registry config (never printed); lockfile only outside monorepos
  rm -rf "$1"; mkdir -p "$1"
  cp "$PKG_JSON" "$1/package.json"
  local f
  for f in .npmrc .yarnrc; do
    [ -f "$ROOT/$f" ] && cp "$ROOT/$f" "$1/"
    [ -f "$PROJECT/$f" ] && cp "$PROJECT/$f" "$1/"
  done
  # Drop what cannot resolve outside the repository: workspaces and local protocols.
  node -e '
    const f=process.argv[1]; const p=require(f); const out=[];
    delete p.workspaces;
    for (const s of ["dependencies","devDependencies","optionalDependencies","peerDependencies"]) {
      for (const [n,v] of Object.entries(p[s]||{})) if (/^(workspace|file|link|portal):/.test(String(v))) { out.push(n+"@"+v); delete p[s][n]; }
    }
    require("fs").writeFileSync(f, JSON.stringify(p,null,2));
    if (out.length) require("fs").writeFileSync(require("path").join(require("path").dirname(f),"skipped-local-deps.txt"), out.join("\n")+"\n");
  ' "$1/package.json"
}
lock_copy() { # <dir> <lockfile> : only when the lockfile belongs to this package
  [ "$MONO" = 0 ] && [ -f "$ROOT/$2" ] && cp "$ROOT/$2" "$1/" ; true
}
skipped_note() { [ -s "$1/skipped-local-deps.txt" ] && echo "" && echo "Left out of the scratch copy (local protocols): $(tr '\n' ' ' < "$1/skipped-local-deps.txt")"; true; }

# ---------- npm ----------
if [[ ",$MANAGERS," == *",npm,"* ]]; then
  d="$SCRATCH/npm"; prepare "$d"
  npm_run() { # <name> <from-lock|fresh> [flags...]
    local name="$1" mode="$2"; shift 2
    rm -f "$d/package-lock.json" "$d/npm-shrinkwrap.json"
    [ "$mode" = "from-lock" ] && { lock_copy "$d" package-lock.json; lock_copy "$d" npm-shrinkwrap.json; }
    ( cd "$d" && npm install --package-lock-only --ignore-scripts --no-audit --no-fund "$@" > "npm-$name.log" 2>&1; echo $? > "npm-$name.exit" )
  }
  if [ "$MONO" = 0 ] && { [ -f "$ROOT/package-lock.json" ] || [ -f "$ROOT/npm-shrinkwrap.json" ]; }; then npm_run from-lock from-lock; else echo "n/a" > "$d/npm-from-lock.exit"; fi
  npm_run fresh fresh
  npm_run fresh-strict fresh --strict-peer-deps
  npm_run legacy fresh --legacy-peer-deps
  ( cd "$d" && npm ls --all --package-lock-only > npm-ls.txt 2>&1 )
  {
    echo ""
    echo "## npm $(npm -v)"
    echo ""
    echo "| Run | Meaning | Exit |"
    echo "|-----|---------|------|"
    echo "| from lock | \`npm install\` on top of the project's current package-lock | $(cat "$d/npm-from-lock.exit") |"
    echo "| fresh | the manifest resolves on its own (npm 7+ default peer rules) | $(cat "$d/npm-fresh.exit") |"
    echo "| fresh, --strict-peer-deps | every peer mismatch is an error | $(cat "$d/npm-fresh-strict.exit") |"
    echo "| fresh, --legacy-peer-deps | peers ignored (npm 6 behaviour); used for the \`npm ls\` list below | $(cat "$d/npm-legacy.exit") |"
    echo ""
    echo "Peer ranges the resolved tree violates (from \`npm ls\` after --legacy-peer-deps):"
    echo ""
    echo '```text'
    grep -oE '"[^"]+" from node_modules/[^ ,]+' "$d/npm-ls.txt" | sed 's|node_modules/||g' | sort -u | head -60
    echo '```'
    for run in from-lock fresh; do
      ex="$(cat "$d/npm-$run.exit")"
      if [ "$ex" != "0" ] && [ "$ex" != "n/a" ]; then
        echo ""; echo "ERESOLVE detail ($run):"; echo ""; echo '```text'
        grep -E 'While resolving|Found: |Could not resolve|Conflicting peer|peer [^ ]+@"|from the root project' "$d/npm-$run.log" | sed -E 's/^npm (ERR!|error|warn) *//' | awk '!seen[$0]++' | head -25
        echo '```'
      fi
    done
    skipped_note "$d"
  } >> "$SUMMARY"
fi

# ---------- yarn (classic or berry, following the project) ----------
if [[ ",$MANAGERS," == *",yarn,"* ]]; then
  d="$SCRATCH/yarn"; prepare "$d"
  export COREPACK_ENABLE_DOWNLOAD_PROMPT=0 COREPACK_ENABLE_STRICT=0
  if [ "$BERRY" = 1 ]; then
    cp "$ROOT/.yarnrc.yml" "$d/"
    for sub in releases plugins; do [ -d "$ROOT/.yarn/$sub" ] && mkdir -p "$d/.yarn" && cp -R "$ROOT/.yarn/$sub" "$d/.yarn/"; done
    lock_copy "$d" yarn.lock
    if grep -qE '^yarnPath:' "$d/.yarnrc.yml" && [ -d "$d/.yarn/releases" ]; then YARN="yarn"
    elif [[ "$pm_field" == yarn@* ]]; then YARN="corepack ${pm_field%%+*}"
    else YARN="corepack yarn@stable"; fi
    ( cd "$d" && touch yarn.lock && $YARN install --mode=update-lockfile > yarn.log 2>&1; echo $? > yarn.exit; $YARN explain peer-requirements > yarn-peers.txt 2>&1 )
    {
      echo ""
      echo "## yarn berry ($( cd "$d" && $YARN -v 2>/dev/null | tail -1))"
      echo ""
      echo "- resolution (--mode=update-lockfile): exit $(cat "$d/yarn.exit")"
      echo "- peer problems (YN0060/YN0002): $(grep -cE 'YN0060|YN0002' "$d/yarn.log")"
      echo ""
      echo '```text'
      grep -E 'YN0060|YN0002|YN0001' "$d/yarn.log" | sed -E 's/^➤ //' | awk '!seen[$0]++' | head -40
      grep -E '✘' "$d/yarn-peers.txt" | head -20
      echo '```'
      skipped_note "$d"
    } >> "$SUMMARY"
  else
    rm -f "$d/package-lock.json" "$d/npm-shrinkwrap.json"
    lock_copy "$d" yarn.lock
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
      skipped_note "$d"
    } >> "$SUMMARY"
  fi
fi

# ---------- pnpm ----------
if [[ ",$MANAGERS," == *",pnpm,"* ]]; then
  d="$SCRATCH/pnpm"; prepare "$d"
  [ -f "$ROOT/pnpm-workspace.yaml" ] && [ "$MONO" = 0 ] && cp "$ROOT/pnpm-workspace.yaml" "$d/"
  if command -v pnpm >/dev/null 2>&1; then PNPM=(pnpm); else PNPM=(npx -y -p pnpm pnpm); fi
  pnpm_run() { # <name> <from-lock|fresh> [flags...]
    local name="$1" mode="$2"; shift 2
    rm -f "$d/pnpm-lock.yaml"; [ "$mode" = "from-lock" ] && lock_copy "$d" pnpm-lock.yaml
    ( cd "$d" && "${PNPM[@]}" install --lockfile-only --ignore-scripts "$@" > "pnpm-$name.log" 2>&1; echo $? > "pnpm-$name.exit" )
  }
  pnpm_run fresh fresh
  pnpm_run fresh-strict fresh --config.strict-peer-dependencies=true
  ( cd "$d" && "${PNPM[@]}" peers check > pnpm-peers.txt 2>&1 || true )
  {
    echo ""
    echo "## pnpm $( "${PNPM[@]}" -v 2>/dev/null | tail -1)"
    echo ""
    echo "- fresh: exit $(cat "$d/pnpm-fresh.exit") · strict-peer-dependencies: exit $(cat "$d/pnpm-fresh-strict.exit")"
    echo "- note: pnpm 8 links mismatched peers silently; pnpm 10+ warns. Allow a range with"
    echo "  \`peerDependencyRules.allowedVersions\` (pnpm-workspace.yaml in pnpm 10+, package.json \`pnpm\` field before)."
    echo ""
    echo '```text'
    grep -hE 'ERR_PNPM|pnpm.*ignored' "$d/pnpm-fresh-strict.log" "$d/pnpm-fresh.log" 2>/dev/null | awk '!seen[$0]++' | head -10
    if [ -s "$d/pnpm-peers.txt" ]; then echo "--- pnpm peers check"; head -60 "$d/pnpm-peers.txt"
    else grep -hE 'unmet peer|✕|Issues with peer|WARN.*peer|Wanted|^ +[^ ]+@[0-9]' "$d/pnpm-fresh-strict.log" "$d/pnpm-fresh.log" 2>/dev/null | awk '!seen[$0]++' | head -40; fi
    echo '```'
    skipped_note "$d"
  } >> "$SUMMARY"
fi

echo "" >> "$SUMMARY"
echo "Logs: \`$SCRATCH\`" >> "$SUMMARY"
cat "$SUMMARY"
exit 0
