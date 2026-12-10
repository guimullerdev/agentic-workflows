#!/usr/bin/env bash
# git-tidy.sh: get a repo ready for a new session without touching anyone's work.
#   1. fetch origin (time-boxed) and fast-forward the local base branch;
#   2. move the main checkout to the base branch when its current branch is done (merged, squash-merged
#      or deleted on origin), clean, and no other Claude session is open in that folder;
#   3. remove linked worktrees nobody is using (clean, idle, not locked, not an app session's).
# Report-only by default. --apply acts; --hook acts and prints SessionStart JSON (silent when idle).
# Never: stash, reset, force-remove, delete a branch, push, or touch a dirty tree.
# Written for bash 3.2 (macOS default).
set -u

usage() {
  cat <<'EOF'
usage: git-tidy.sh [-C <dir>] [--apply | --hook] [--base <branch>] [--no-switch] [--no-fetch]
                   [--idle-hours N] [--stale-days N]
  -C <dir>        repo to tidy (default: current folder)
  --apply         do it (default: only say what would be done)
  --hook          SessionStart hook mode: reads the hook JSON on stdin, runs only on "startup",
                  acts, prints {"systemMessage","hookSpecificOutput"} when something happened
  --base <b>      base branch (default: git config housekeeping.base, else develop, origin/HEAD, main, master)
  --no-switch     never change the main checkout's branch
  --no-fetch      use the last fetched state of origin
  --idle-hours N  a worktree on a finished branch is removed after N idle hours (default 2)
  --stale-days N  a worktree on an unfinished branch is removed after N idle days (default 7)
Per-repo settings (git config): housekeeping.enabled=false, housekeeping.switch=false,
housekeeping.base=<branch>, housekeeping.idleHours=N, housekeeping.staleDays=N.
EOF
}

MODE=report HOOK=0 SWITCH=1 FETCH=1 DIR=$PWD BASE_ARG="" IDLE_HOURS="" STALE_DAYS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) MODE=apply ;;
    --hook) HOOK=1; MODE=apply ;;
    --no-switch) SWITCH=0 ;;
    --no-fetch) FETCH=0 ;;
    --base) BASE_ARG=${2:-}; shift ;;
    --idle-hours) IDLE_HOURS=${2:-}; shift ;;
    --stale-days) STALE_DAYS=${2:-}; shift ;;
    -C|--repo) DIR=${2:-}; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

# --- hook input: run only for brand-new sessions, in the session's folder --------------------------
if [ "$HOOK" = 1 ]; then
  input=""
  [ -t 0 ] || input=$(cat)
  src=$(printf '%s' "$input" | sed -n 's/.*"source"[[:space:]]*:[[:space:]]*"\([a-z]*\)".*/\1/p' | head -1)
  [ -n "$src" ] && [ "$src" != startup ] && exit 0
  hcwd=$(printf '%s' "$input" | sed -n 's/.*"cwd"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -1)
  [ -n "$hcwd" ] && [ -d "$hcwd" ] && DIR=$hcwd
fi

quiet_exit() { [ "$HOOK" = 1 ] && exit 0; echo "$1"; exit 0; }

cd "$DIR" 2>/dev/null || quiet_exit "not a folder: $DIR"
TOP=$(git rev-parse --show-toplevel 2>/dev/null) || quiet_exit "not inside a git work tree: $DIR"
COMMON=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || quiet_exit "git too old (needs 2.31+)"
MAIN=$(git worktree list --porcelain | sed -n '1s/^worktree //p')
git rev-parse --verify --quiet HEAD >/dev/null || quiet_exit "repo has no commits yet"

[ "$(git config --bool housekeeping.enabled 2>/dev/null)" = false ] && quiet_exit "disabled here (git config housekeeping.enabled false)"
[ "$(git config --bool housekeeping.switch 2>/dev/null)" = false ] && SWITCH=0
[ -n "$IDLE_HOURS" ] || IDLE_HOURS=$(git config housekeeping.idleHours 2>/dev/null || echo 2)
[ -n "$STALE_DAYS" ] || STALE_DAYS=$(git config housekeeping.staleDays 2>/dev/null || echo 7)

# One run per repo at a time (several sessions can start together). Stale after 10 minutes.
LOCK="$COMMON/housekeeping.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +10 2>/dev/null)" ]; then
    rm -rf "$LOCK"; mkdir "$LOCK" 2>/dev/null || quiet_exit "another housekeeping run holds $LOCK"
  else
    quiet_exit "another housekeeping run holds $LOCK"
  fi
fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

# --- output buckets ------------------------------------------------------------------------------
NL='
'
DONE="" PLAN="" KEPT="" NOTE="" FAIL=""
add() { eval "$1=\"\${$1}- \$2\${NL}\""; }
act() { # act "<what>" cmd args…: run it (apply) or record it (report)
  local what=$1 out; shift
  if [ "$MODE" = apply ]; then
    if out=$("$@" 2>&1 </dev/null); then add DONE "$what"; return 0; fi
    add FAIL "$what: $(printf '%s' "$out" | tail -1)"; return 1
  fi
  add PLAN "$what"; return 0
}

with_timeout() { # with_timeout <secs> cmd…: kill cmd after <secs>; returns 124 on timeout
  local secs=$1 pid n=0; shift
  "$@" & pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$n" -ge $((secs * 10)) ]; then kill "$pid" 2>/dev/null; wait "$pid" 2>/dev/null; return 124; fi
    sleep 0.1; n=$((n + 1))
  done
  wait "$pid"
}

ref_exists() { git show-ref --verify --quiet "$1"; }
mtime() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1" 2>/dev/null || echo 0; }
rel() { case "$1" in "$MAIN") printf 'the main checkout' ;; "$MAIN"/*) printf '%s' "${1#"$MAIN"/}" ;; *) printf '%s' "$1" ;; esac; }
is_dirty() { # staged, unstaged or untracked changes; linked worktrees nested in the folder do not count
  git -C "$1" status --porcelain --untracked-files=all 2>/dev/null | WT="$1" LINKED="$LINKED" awk '
    BEGIN { n = split(ENVIRON["LINKED"], lk, "\n"); for (i = 1; i <= n; i++) skip[lk[i] "/"] = 1 }
    /^\?\? / && skip[ENVIRON["WT"] "/" substr($0, 4)] { next }
    { found = 1; exit }
    END { exit !found }'
}

# --- fetch and base branch -----------------------------------------------------------------------
# No prompts, no hanging on ssh, and no index refresh by `git status` (it would reset the idle clock).
export GIT_TERMINAL_PROMPT=0 GIT_OPTIONAL_LOCKS=0
export GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh -o BatchMode=yes -o ConnectTimeout=5}"
HAS_ORIGIN=0
git remote get-url origin >/dev/null 2>&1 && HAS_ORIGIN=1
FETCHED=no
if [ "$HAS_ORIGIN" = 1 ] && [ "$FETCH" = 1 ]; then
  if with_timeout 20 git fetch --prune --quiet origin >/dev/null 2>&1 </dev/null; then FETCHED=yes
  else add NOTE "fetch failed or timed out (offline?); used the last known state of origin"; fi
fi

BASE=${BASE_ARG:-$(git config housekeeping.base 2>/dev/null)}
if [ -z "$BASE" ]; then
  if ref_exists refs/remotes/origin/develop || ref_exists refs/heads/develop; then BASE=develop
  else
    BASE=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')
    if [ -z "$BASE" ]; then
      for b in main master; do
        if ref_exists "refs/remotes/origin/$b" || ref_exists "refs/heads/$b"; then BASE=$b; break; fi
      done
    fi
  fi
fi
[ -n "$BASE" ] || quiet_exit "no base branch found (develop, origin/HEAD, main, master): pass --base"
UP="" # what "done" is measured against
if ref_exists "refs/remotes/origin/$BASE"; then UP="refs/remotes/origin/$BASE"
elif ref_exists "refs/heads/$BASE"; then UP="refs/heads/$BASE"
else quiet_exit "base branch $BASE exists neither locally nor on origin: pass --base"; fi

# --- worktrees and processes ---------------------------------------------------------------------
list_worktrees() { # path<TAB>head<TAB>branch<TAB>flags
  git worktree list --porcelain | awk '
    function out() { if (p != "") print p "\t" h "\t" b "\t" f }
    /^worktree / { out(); p = substr($0, 10); h = ""; b = ""; f = "" }
    /^HEAD / { h = substr($0, 6) }
    /^branch / { b = substr($0, 8); sub("^refs/heads/", "", b) }
    /^detached/ { f = f "detached," }
    /^locked/ { f = f "locked," }
    /^prunable/ { f = f "prunable," }
    END { out() }'
}
WORKTREES=$(list_worktrees)
LINKED=$(printf '%s\n' "$WORKTREES" | awk -F'\t' 'NR > 1 { print $1 }')
worktree_of() { printf '%s\n' "$WORKTREES" | awk -F'\t' -v b="$1" '$3 == b { print $1; exit }'; }

# Processes whose working folder is inside a path (lsof on macOS, /proc on Linux), minus this
# script's own ancestors (the Claude session that runs the hook).
ANCESTORS=" "
p=$$
while [ -n "$p" ] && [ "$p" -gt 1 ] 2>/dev/null; do
  ANCESTORS="$ANCESTORS$p "
  p=$(ps -o ppid= -p "$p" 2>/dev/null | tr -d ' ')
done
if command -v lsof >/dev/null 2>&1; then
  PROCS=$(lsof -nP +c 0 -d cwd -Fpcn 2>/dev/null | awk '/^p/ { p = substr($0, 2) } /^c/ { c = substr($0, 2) } /^n/ { print p "\t" c "\t" substr($0, 2) }')
elif [ -d /proc/self ]; then
  PROCS=$(for d in /proc/[0-9]*; do c=$(readlink "$d/cwd" 2>/dev/null) && printf '%s\t%s\t%s\n' "${d#/proc/}" "$(cat "$d/comm" 2>/dev/null)" "$c"; done)
else
  PROCS=""
fi
procs_in() { # procs_in <dir> <claude-only 0|1> [exclude linked worktrees 0|1] → "name(pid) …"
  D="$1" ONLY="$2" EXCL="${3:-0}" ANC="$ANCESTORS" LINKED="$LINKED" awk -F'\t' '
    BEGIN { d = ENVIRON["D"]; n = split(ENVIRON["LINKED"], lk, "\n") }
    $3 == d || index($3, d "/") == 1 {
      if (index(ENVIRON["ANC"], " " $1 " ")) next
      if (ENVIRON["ONLY"] == 1 && $2 != "claude") next
      if (ENVIRON["EXCL"] == 1) for (i = 1; i <= n; i++) if (lk[i] != "" && ($3 == lk[i] || index($3, lk[i] "/") == 1)) next
      printf "%s%s(%s)", sep, $2, $1; sep = " "
    }' <<EOF
$PROCS
EOF
}

# --- branch state --------------------------------------------------------------------------------
in_progress() { # rebase/merge/… running in the work tree whose git dir is $1
  local g=$1
  [ -d "$g/rebase-merge" ] || [ -d "$g/rebase-apply" ] && { echo rebase; return; }
  [ -f "$g/MERGE_HEAD" ] && { echo merge; return; }
  [ -f "$g/CHERRY_PICK_HEAD" ] && { echo cherry-pick; return; }
  [ -f "$g/REVERT_HEAD" ] && { echo revert; return; }
  [ -f "$g/BISECT_LOG" ] && { echo bisect; return; }
}
squashed() { # the branch's whole diff already landed in $UP as one commit (squash merge)
  local b=$1 mb tree tmp
  mb=$(git merge-base "$UP" "$b" 2>/dev/null) || return 1
  tree=$(git rev-parse "$b^{tree}" 2>/dev/null) || return 1
  tmp=$(GIT_AUTHOR_NAME=h GIT_AUTHOR_EMAIL=h@h GIT_COMMITTER_NAME=h GIT_COMMITTER_EMAIL=h@h \
    git commit-tree "$tree" -p "$mb" -m _ 2>/dev/null) || return 1
  case "$(git cherry "$UP" "$tmp" 2>/dev/null)" in -*) return 0 ;; esac
  return 1
}
SQUASH_CHECK=1
DEFAULT_BRANCH=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')
branch_state() { # base | long-lived | fresh | merged | squashed | gone | unmerged
  local b=$1 log
  [ "$b" = "$BASE" ] && { echo base; return; }
  case "$b" in
    main | master | develop | dev | trunk | staging | production | "$DEFAULT_BRANCH") echo long-lived; return ;;
  esac
  # Upstream deleted on origin after a fetch --prune: the usual trace of a merged PR.
  [ "$(git for-each-ref --format='%(upstream:track)' "refs/heads/$b")" = "[gone]" ] && { echo gone; return; }
  if git merge-base --is-ancestor "refs/heads/$b" "$UP" 2>/dev/null; then
    # Every commit is already in base: merged, or just created and still empty. The branch reflog
    # tells them apart: an empty branch only has its "branch: Created from …" line.
    log=$(git reflog show --format=%gs "refs/heads/$b" 2>/dev/null)
    if [ -n "$log" ] && ! printf '%s\n' "$log" | grep -qv '^branch: Created'; then echo fresh; else echo merged; fi
    return
  fi
  [ "$SQUASH_CHECK" = 1 ] && squashed "refs/heads/$b" && { echo squashed; return; }
  echo unmerged
}
is_done() { case "$1" in merged | squashed | gone) return 0 ;; esac; return 1; }
delete_hint() { case "$1" in merged) echo "git branch -d $2" ;; *) echo "git branch -D $2" ;; esac; }

# --- fast-forward the base branch wherever it lives ----------------------------------------------
ff_base() {
  [ "$UP" = "refs/remotes/origin/$BASE" ] || return 0
  local lb="refs/heads/$BASE" where behind
  ref_exists "$lb" || return 0
  git merge-base --is-ancestor "$UP" "$lb" && return 0
  if ! git merge-base --is-ancestor "$lb" "$UP"; then add KEPT "$BASE: local and origin have diverged; not touched"; return 0; fi
  behind=$(git rev-list --count "$lb..$UP")
  where=$(worktree_of "$BASE")
  if [ -z "$where" ]; then
    act "$BASE fast-forwarded by $behind commit(s)" git update-ref -m "housekeeping: fast-forward" "$lb" "$UP" "$(git rev-parse "$lb")"
  elif is_dirty "$where"; then
    add KEPT "$BASE is $behind commit(s) behind origin but has uncommitted changes at $(rel "$where")"
  else
    act "$BASE fast-forwarded by $behind commit(s)" git -C "$where" merge --ff-only --quiet "$UP"
  fi
}

# --- 1. the main checkout ------------------------------------------------------------------------
CHECKOUT=""
if [ "$TOP" = "$MAIN" ]; then
  cur=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || true)
  op=$(in_progress "$(git rev-parse --path-format=absolute --git-dir)")
  if [ -n "$op" ]; then
    CHECKOUT="on ${cur:-detached HEAD}: a $op is in progress, left as is"
  elif [ "$cur" = "$BASE" ]; then
    CHECKOUT="on $BASE"
  elif [ "$SWITCH" = 0 ]; then
    CHECKOUT="on ${cur:-detached HEAD} (switching disabled)"
  elif is_dirty "$MAIN"; then
    CHECKOUT="on ${cur:-detached HEAD} with uncommitted changes: left as is"
  else
    others=$(procs_in "$MAIN" 1 1)
    if [ -z "$cur" ]; then
      state=unmerged
      git merge-base --is-ancestor HEAD "$UP" 2>/dev/null && state=merged
    else
      state=$(branch_state "$cur")
    fi
    if ! is_done "$state"; then
      case "$state" in
        fresh) CHECKOUT="on $cur (new branch, no commits yet): left as is" ;;
        long-lived) CHECKOUT="on $cur (long-lived branch): left as is" ;;
        *) CHECKOUT="on ${cur:-detached HEAD} (not merged into $BASE): left as is" ;;
      esac
    elif [ -n "$others" ]; then
      CHECKOUT="on $cur ($state) but another Claude session is open in this folder [$others]: not switched"
    elif [ -n "$(worktree_of "$BASE")" ]; then
      CHECKOUT="on $cur ($state); $BASE is checked out at $(rel "$(worktree_of "$BASE")"): not switched"
    else
      if ref_exists "refs/heads/$BASE"; then
        act "switched the checkout from ${cur:-detached HEAD} ($state) to $BASE" git switch --quiet "$BASE"
      else
        act "switched the checkout from ${cur:-detached HEAD} ($state) to a new $BASE tracking origin" \
          git switch --quiet -c "$BASE" --track "origin/$BASE"
      fi
      ok=$?
      [ "$MODE" = apply ] && WORKTREES=$(list_worktrees)
      if [ "$ok" = 0 ]; then
        [ "$MODE" = apply ] && CHECKOUT="now on $BASE (was ${cur:-detached HEAD}, $state)" || CHECKOUT="would move from ${cur:-detached HEAD} ($state) to $BASE"
        [ -n "$cur" ] && add NOTE "branch $cur is $state; to delete it: $(delete_hint "$state" "$cur")"
      else
        CHECKOUT="on ${cur:-detached HEAD} ($state): switching to $BASE failed, see failed"
      fi
    fi
  fi
fi
ff_base

# --- 2. linked worktrees -------------------------------------------------------------------------
NOW=$(date +%s)
PRUNE=0
env_kept() { # ignored .env files in the worktree that the main checkout lacks or has different
  local wt=$1 f out=""
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    if [ ! -f "$MAIN/$f" ] || ! cmp -s "$wt/$f" "$MAIN/$f"; then out="$out $f"; fi
  done <<EOF
$(git -C "$wt" ls-files --others --ignored --exclude-standard --directory 2>/dev/null |
    grep -E '(^|/)\.env(\.[A-Za-z0-9_-]+)?$' | grep -vE '\.(example|sample|template|dist)$' | head -20)
EOF
  printf '%s' "${out# }"
}
while IFS="	" read -r wpath whead wbranch wflags <&3; do
  [ -n "$wpath" ] || continue
  [ "$wpath" = "$MAIN" ] && continue
  name=$(rel "$wpath")
  case "$wflags" in *prunable*) PRUNE=1; continue ;; esac
  [ "$wpath" = "$TOP" ] && continue # this session's own worktree
  case "$wflags" in *locked*) add KEPT "$name: locked"; continue ;; esac
  case "$wbranch:$wpath" in
    claude/*:*/.claude/worktrees/*) add KEPT "$name: belongs to an app session (archiving the session removes it)"; continue ;;
  esac
  users=$(procs_in "$wpath" 0)
  [ -n "$users" ] && { add KEPT "$name: in use [$users]"; continue; }
  is_dirty "$wpath" && { add KEPT "$name: uncommitted changes"; continue; }
  envs=$(env_kept "$wpath")
  [ -n "$envs" ] && { add KEPT "$name: holds ignored env files the main checkout lacks ($envs)"; continue; }
  gd=$(git -C "$wpath" rev-parse --path-format=absolute --git-dir 2>/dev/null)
  [ -n "$(in_progress "$gd")" ] && { add KEPT "$name: a $(in_progress "$gd") is in progress"; continue; }
  last=0
  for f in "$gd/index" "$gd/HEAD" "$gd/logs/HEAD"; do t=$(mtime "$f"); [ "$t" -gt "$last" ] && last=$t; done
  idle_h=$(((NOW - last) / 3600))
  if [ -n "$wbranch" ]; then
    state=$(branch_state "$wbranch")
  elif git merge-base --is-ancestor "$whead" "$UP" 2>/dev/null; then state=merged
  elif [ -n "$(git for-each-ref --contains "$whead" --count=1 refs/heads refs/remotes 2>/dev/null)" ]; then state=unmerged
  else add KEPT "$name: detached HEAD with commits on no branch"; continue; fi
  if is_done "$state" || [ "$state" = base ]; then limit=$IDLE_HOURS; else limit=$((STALE_DAYS * 24)); fi
  if [ "$idle_h" -lt "$limit" ]; then add KEPT "$name: ${wbranch:-detached} ($state), active ${idle_h}h ago"; continue; fi
  act "removed worktree $name (${wbranch:-detached}, $state, idle ${idle_h}h; the branch stays)" git worktree remove "$wpath"
done 3<<EOF
$WORKTREES
EOF
[ "$PRUNE" = 1 ] && act "pruned worktree records whose folder is gone" git worktree prune
[ "$MODE" = apply ] && WORKTREES=$(list_worktrees)

# --- 3. local branches already done (reported, never deleted here) -------------------------------
DONE_BRANCHES=""
n=0
[ "$HOOK" = 1 ] && SQUASH_CHECK=0 # keep session start fast; the manual run finds squash merges too
for b in $(git for-each-ref --format='%(refname:short)' refs/heads | head -60); do
  [ "$b" = "$BASE" ] && continue
  [ -n "$(worktree_of "$b")" ] && continue
  s=$(branch_state "$b")
  is_done "$s" && { DONE_BRANCHES="$DONE_BRANCHES $b($s)"; n=$((n + 1)); }
done

# --- output --------------------------------------------------------------------------------------
LOG="$COMMON/housekeeping.log"
summary() {
  printf 'repo %s · base %s · fetched %s\n' "$(basename "$MAIN")" "$BASE" "$FETCHED"
  [ -n "$CHECKOUT" ] && printf 'checkout: %s\n' "$CHECKOUT"
  [ -n "$DONE" ] && printf 'done:\n%s' "$DONE"
  [ -n "$PLAN" ] && printf 'would (re-run with --apply):\n%s' "$PLAN"
  [ -n "$FAIL" ] && printf 'failed:\n%s' "$FAIL"
  [ -n "$KEPT" ] && printf 'kept:\n%s' "$KEPT"
  [ -n "$NOTE" ] && printf 'notes:\n%s' "$NOTE"
  [ "$n" -gt 0 ] && printf 'finished local branches (%s):%s\n' "$n" "$DONE_BRANCHES"
  return 0
}
if [ "$HOOK" = 0 ]; then summary; exit 0; fi

{ printf '%s ' "$(date '+%Y-%m-%d %H:%M:%S')"; summary; } >>"$LOG" 2>/dev/null
# Silent unless something changed, failed, or the checkout was left on a finished branch.
[ -z "$DONE$FAIL" ] && case "$CHECKOUT" in *"not switched"*) ;; *) exit 0 ;; esac
json() { printf '%s' "$1" | awk 'BEGIN { ORS = "" } { gsub(/\\/, "\\\\"); gsub(/"/, "\\\""); gsub(/\t/, "\\t"); if (NR > 1) print "\\n"; print }'; }
short=""
part() { short="${short:+$short · }$1"; }
case "$DONE" in *"switched the checkout"*) part "moved to $BASE" ;; esac
ff=$(printf '%s' "$DONE" | sed -n 's/.*fast-forwarded by \([0-9]*\).*/\1/p' | head -1)
[ -n "$ff" ] && part "$BASE +$ff"
rm_n=$(printf '%s' "$DONE" | grep -c 'removed worktree')
[ "$rm_n" -gt 0 ] && part "$rm_n worktree(s) removed"
case "$DONE" in *pruned*) part "stale worktree records pruned" ;; esac
fail_n=$(printf '%s' "$FAIL" | grep -c .)
[ "$fail_n" -gt 0 ] && part "$fail_n step(s) failed"
[ -n "$short" ] || short=$CHECKOUT
printf '{"systemMessage":"%s","hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s"}}\n' \
  "$(json "housekeeping: $short")" "$(json "Session-start housekeeping (git-tidy.sh) ran in this repo:
$(summary)")"
