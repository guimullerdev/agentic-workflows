#!/usr/bin/env bash
# Copies local, git-ignored config files (.env, .env.local, .env.development…, an ignored .npmrc)
# from the user's checkout into the migration worktree, so install/test/build see the same local
# environment. Prints file NAMES only, never contents. Never overwrites a file in the worktree.
# Ignored files are not part of `git diff`, so they never reach the patch.
#
# Usage: copy-local-files.sh <repo-root> <worktree> [--package <dir>] [--extra '<glob>']...
#   --package  also look in this folder (monorepo app), relative to the repo root
#   --extra    more basename globs to copy, e.g. --extra 'config.local.js'
set -uo pipefail

R="$(cd "$1" && pwd)"; WT="$(cd "$2" && pwd)"; shift 2
PKG=""; EXTRA=()
while [ $# -gt 0 ]; do
  case "$1" in
    --package) PKG="${2%/}"; shift 2 ;;
    --extra) EXTRA+=("$2"); shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

matches() { # <basename>
  case "$1" in
    .env.example|.env.sample|.env.template|.env.dist|.env.defaults) return 1 ;;
    .env|.env.*|.npmrc|.yarnrc|.yarnrc.yml) return 0 ;;
  esac
  local g; for g in "${EXTRA[@]+"${EXTRA[@]}"}"; do
    # shellcheck disable=SC2254
    case "$1" in $g) return 0 ;; esac
  done
  return 1
}

copied=0; skipped=0
dirs=(".")
[ -n "$PKG" ] && [ "$PKG" != "." ] && dirs+=("$PKG")
for d in "${dirs[@]}"; do
  # Ignored entries in this folder only (no recursion into ignored directories such as node_modules).
  while IFS= read -r f; do
    case "$f" in */) continue ;; esac
    [ "$(dirname "$f")" = "$d" ] || continue
    b="$(basename "$f")"
    matches "$b" || continue
    if [ -e "$WT/$f" ]; then echo "skip (exists in worktree): $f"; skipped=$((skipped + 1)); continue; fi
    mkdir -p "$WT/$(dirname "$f")"
    cp -p "$R/$f" "$WT/$f" && echo "copied: $f" && copied=$((copied + 1))
  done < <(git -C "$R" ls-files --others --ignored --exclude-standard --directory -- "$d" 2>/dev/null | sed 's|^\./||')
done
echo "local files copied: $copied, skipped: $skipped (names only; contents never printed)"
