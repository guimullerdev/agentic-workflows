#!/usr/bin/env bash
# Runs install / lint / typecheck / test / build / storybook in a project, with logs, exit codes,
# durations and extracted metrics, so a baseline and a post-migration run compare line by line.
#
# Usage:
#   run-checks.sh <project-dir> <label> --out <artifacts-dir>
#                 [--steps install,lint,typecheck,test,build,storybook] [--install frozen|plain]
#                 [--node-cmd "<prefix that selects Node>"] [--root <dir>] [--timeout <seconds>]
#
#   <project-dir>  the app package (in a monorepo, the package folder)
#   --root         folder with the lockfile; default: walk up from <project-dir> to the first lockfile
#                  (stops at the git top level). Install runs there; scripts run in <project-dir>.
#   --node-cmd     prefix run through eval; `{dir}` is replaced by <project-dir> relative to --root
#                  ("" for install). Never call the variable holding it PREFIX: nvm refuses to run.
#                    "fnm exec --using=14 --"       "volta run --node 14 --"     "mise exec node@14 --"
#                    "source ~/.nvm/nvm.sh >/dev/null && nvm exec 14"
#                    "docker run --rm -e CI=true -e HUSKY=0 -e HUSKY_SKIP_INSTALL=1 -e SKIP_SIMPLE_GIT_HOOKS=1 -e LEFTHOOK=0 -v <root>:/app -w /app/{dir} node:14"
#   --timeout      per step, default 1800. A step that hangs is killed (process group) and gets exit 124.
#
# Safety: git hook installers are disabled (husky 4 and 5+, simple-git-hooks, lefthook), a lint
# script with --fix/--write runs as a read-only variant, and every step is checked for changes to
# files in the worktree (reported in <step>.modified.txt, never reverted automatically).
# Writes <out>/logs/<label>/{env.txt,summary.tsv,<step>.log,<step>.metrics.txt}. Always exits 0.
set -uo pipefail

PROJECT="$(cd "$1" && pwd)"; LABEL="$2"; shift 2
STEPS="install,lint,typecheck,test,build,storybook"; INSTALL_MODE="frozen"; NODE_CMD=""; OUT=""; ROOT=""; TIMEOUT=1800
while [ $# -gt 0 ]; do
  case "$1" in
    --steps) STEPS="$2"; shift 2 ;;
    --install) INSTALL_MODE="$2"; shift 2 ;;
    --node-cmd) NODE_CMD="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --root) ROOT="$(cd "$2" && pwd)"; shift 2 ;;
    --timeout) TIMEOUT="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$OUT" ] || { echo "--out <artifacts-dir> is required" >&2; exit 2; }
mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
LOGDIR="$OUT/logs/$LABEL"; mkdir -p "$LOGDIR"

has_lock() { [ -f "$1/package-lock.json" ] || [ -f "$1/npm-shrinkwrap.json" ] || [ -f "$1/yarn.lock" ] || [ -f "$1/pnpm-lock.yaml" ]; }
if [ -z "$ROOT" ]; then
  top="$(git -C "$PROJECT" rev-parse --show-toplevel 2>/dev/null || echo /)"
  d="$PROJECT"
  while :; do
    if has_lock "$d"; then ROOT="$d"; break; fi
    if [ "$d" = "$top" ] || [ "$d" = "/" ]; then ROOT="$PROJECT"; break; fi
    d="$(dirname "$d")"
  done
fi
REL="${PROJECT#"$ROOT"}"; REL="${REL#/}"

export CI=true BROWSER=none
export HUSKY=0 HUSKY_SKIP_INSTALL=1 SKIP_SIMPLE_GIT_HOOKS=1 LEFTHOOK=0
export ADBLOCK=1 DISABLE_OPENCOLLECTIVE=1 npm_config_update_notifier=false

if [ -f "$ROOT/pnpm-lock.yaml" ]; then PM=pnpm
elif [ -f "$ROOT/yarn.lock" ]; then if [ -f "$ROOT/.yarnrc.yml" ]; then PM=yarn-berry; else PM=yarn; fi
else PM=npm; fi

node_cmd_for() { local c="${NODE_CMD//\{dir\}/$1}"; echo "$c"; }
script_of() { node -e 'const s=(require(process.argv[1]).scripts||{})[process.argv[2]];if(s)process.stdout.write(s)' "$PROJECT/package.json" "$1" 2>/dev/null; }
first_script() { for s in "$@"; do [ -n "$(script_of "$s")" ] && { echo "$s"; return; }; done; }
run_script_cmd() {
  case "$PM" in
    npm) echo "npm run $1${2:+ -- $2}" ;;
    pnpm) echo "pnpm run $1${2:+ $2}" ;;
    yarn|yarn-berry) echo "yarn $1${2:+ $2}" ;;
  esac
}
install_cmd() {
  case "$PM:$INSTALL_MODE" in
    npm:frozen) if [ -f "$ROOT/package-lock.json" ] || [ -f "$ROOT/npm-shrinkwrap.json" ]; then echo "npm ci --no-audit --no-fund"; else echo "npm install --no-audit --no-fund"; fi ;;
    npm:plain) echo "npm install --no-audit --no-fund" ;;
    yarn:frozen) echo "yarn install --frozen-lockfile --non-interactive" ;;
    yarn:plain) echo "yarn install --non-interactive" ;;
    yarn-berry:frozen) echo "yarn install --immutable" ;;
    yarn-berry:plain) echo "yarn install" ;;
    pnpm:frozen) echo "pnpm install --frozen-lockfile" ;;
    pnpm:plain) echo "pnpm install" ;;
  esac
}
hooks_state() {
  local common; common="$(git -C "$ROOT" rev-parse --git-common-dir 2>/dev/null)" || return 0
  case "$common" in /*) ;; *) common="$ROOT/$common" ;; esac
  echo "core.hooksPath=$(git -C "$ROOT" config --get core.hooksPath 2>/dev/null)"
  ls -la "$common/hooks" 2>/dev/null | awk '{print $NF, $5}' | grep -v '\.sample' | sort
}
snapshot() { # content hash of every modified or new (non-ignored) file under the project
  ( cd "$PROJECT" && git ls-files -m -o --exclude-standard -- . ':!build' ':!dist' ':!coverage' ':!storybook-static' ':!out' 2>/dev/null |
    while IFS= read -r f; do printf '%s %s\n' "$(git hash-object "$f" 2>/dev/null || echo gone)" "$f"; done | sort )
}
e2e_scripts() { node -e 'const s=require(process.argv[1]).scripts||{};console.log(Object.keys(s).filter(k=>/e2e|cypress|playwright|nightwatch|testcafe|puppeteer/i.test(k+" "+s[k])).join(", "))' "$PROJECT/package.json" 2>/dev/null; }

{
  echo "label: $LABEL"
  echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "project: $PROJECT"
  echo "root: $ROOT${REL:+ (package: $REL)}"
  echo "package_manager: $PM"
  echo "node_cmd: ${NODE_CMD:-<none>}"
  echo "node: $(cd "$PROJECT" && eval "$(node_cmd_for "$REL") node -v" 2>&1 | tail -1)"
  echo "npm: $(cd "$PROJECT" && eval "$(node_cmd_for "$REL") npm -v" 2>&1 | tail -1)"
  case "$PM" in yarn|yarn-berry) echo "yarn: $(cd "$ROOT" && eval "$(node_cmd_for "") yarn -v" 2>&1 | tail -1)" ;; pnpm) echo "pnpm: $(cd "$ROOT" && eval "$(node_cmd_for "") pnpm -v" 2>&1 | tail -1)" ;; esac
  echo "git_head: $(git -C "$PROJECT" rev-parse --short HEAD 2>/dev/null)"
  echo "timeout_per_step: ${TIMEOUT}s"
  echo "e2e_scripts_not_run: $(e2e_scripts)"
} > "$LOGDIR/env.txt"
printf 'step\texit\tseconds\tmodified_files\tcommand\n' > "$LOGDIR/summary.tsv"

run_with_timeout() { # <dir> <log> <cmd> ; own process group so a hang can be killed whole
  local dir="$1" log="$2" cmd="$3" pid waited=0
  set -m
  ( cd "$dir" && eval "$cmd" ) > "$log" 2>&1 < /dev/null &
  pid=$!
  set +m
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$waited" -ge "$TIMEOUT" ]; then
      kill -TERM -- "-$pid" 2>/dev/null; sleep 5; kill -KILL -- "-$pid" 2>/dev/null
      wait "$pid" 2>/dev/null
      echo "TIMEOUT: killed after ${TIMEOUT}s" >> "$log"
      return 124
    fi
    sleep 2; waited=$((waited + 2))
  done
  wait "$pid"
}

run_step() { # <step> <dir> <cmd> [display]
  local step="$1" dir="$2" cmd="$3" display="${4:-$3}" log="$LOGDIR/$1.log" start end code before after changed hooks_before
  if [ -z "$cmd" ]; then printf '%s\tskipped\t0\t-\t(no script)\n' "$step" >> "$LOGDIR/summary.tsv"; return; fi
  echo "▶ $step: $display"
  before="$(snapshot)"
  [ "$step" = install ] && hooks_before="$(hooks_state)"
  start=$(date +%s)
  local rel=""; [ "$dir" = "$PROJECT" ] && rel="$REL"
  run_with_timeout "$dir" "$log" "$(node_cmd_for "$rel") $cmd" 2>/dev/null
  code=$?
  end=$(date +%s)
  after="$(snapshot)"
  changed="$(diff <(echo "$before") <(echo "$after") | grep -E '^[<>] [^ ]+ .' | sed -E 's/^[<>] [^ ]+ //' | sort -u)"
  if [ -n "$changed" ]; then echo "$changed" > "$LOGDIR/$step.modified.txt"; fi
  printf '%s\t%s\t%s\t%s\t%s\n' "$step" "$code" "$((end - start))" "$(echo "$changed" | grep -c . | tr -d ' ')" "$display" >> "$LOGDIR/summary.tsv"
  echo "  exit $code in $((end - start))s → $log"
  metrics "$step" "$log" > "$LOGDIR/$step.metrics.txt" 2>/dev/null
  if [ -n "$changed" ]; then
    echo "  WARNING: $step changed files in the worktree (see $LOGDIR/$step.modified.txt)"
    echo "modified_files: $(echo "$changed" | tr '\n' ' ')" >> "$LOGDIR/$step.metrics.txt"
  fi
  if [ "$step" = install ] && [ "$hooks_before" != "$(hooks_state)" ]; then
    echo "  WARNING: install changed the git hooks of the repository (shared with the main checkout)" | tee -a "$LOGDIR/install.metrics.txt"
    diff <(echo "$hooks_before") <(hooks_state) > "$LOGDIR/install.hooks-diff.txt"
  fi
}

metrics() {
  local step="$1" log="$2"
  case "$step" in
    install)
      echo "peer_warnings: $(grep -ciE 'peer dep|ERESOLVE|incorrect peer|unmet peer|YN0060|YN0002' "$log")"
      grep -iE 'peer dep|ERESOLVE|incorrect peer|unmet peer|YN0060|YN0002|could not resolve|conflicting peer' "$log" | sed 's/^[[:space:]]*//' | sort -u | head -60
      echo "deprecated: $(grep -ci 'deprecated' "$log")"
      grep -iE 'gyp ERR|node-sass|binding|EBADENGINE|Unsupported engine|ERR_OSSL|TIMEOUT' "$log" | sort -u | head -20 ;;
    lint)
      grep -E '✖ [0-9]+ problems?|[0-9]+ errors?,? (and )?[0-9]+ warnings?|problems? \(' "$log" | tail -3
      echo "error_lines: $(grep -cE '^\s+[0-9]+:[0-9]+\s+error' "$log")"
      echo "warning_lines: $(grep -cE '^\s+[0-9]+:[0-9]+\s+warning' "$log")" ;;
    typecheck)
      echo "ts_errors: $(grep -cE 'error TS[0-9]+' "$log")"
      grep -E 'Found [0-9]+ errors?|[0-9]+ errors? found|No errors!' "$log" | tail -2 ;;
    test)
      grep -E '^(Test Suites|Tests|Snapshots):' "$log" | tail -3
      grep -E '[0-9]+ (passing|failing|pending)' "$log" | tail -3
      echo "react_warnings: $(grep -c 'Warning: ' "$log")"
      echo "--- top React warnings (count, first words) ---"
      grep -oE 'Warning: [^.%(]{0,90}' "$log" | sort | uniq -c | sort -rn | head -25
      echo "--- failing tests ---"
      grep -E '^\s*(●|✕|FAIL )' "$log" | sed 's/^[[:space:]]*//' | sort -u | head -60
      grep -E 'TIMEOUT|Jest did not exit|open handle' "$log" | head -3 ;;
    build|storybook)
      grep -iE 'compiled successfully|compiled with warnings|failed to compile|build failed|error|ERR_OSSL|digital envelope|TIMEOUT' "$log" | head -20
      for d in build dist out storybook-static; do [ -d "$PROJECT/$d" ] && echo "size_kb $d: $(du -sk "$PROJECT/$d" | cut -f1)"; done
      if [ "$step" = build ]; then
        find "$PROJECT/build/static/js" "$PROJECT/dist" -maxdepth 2 -name '*.js' -size +1k 2>/dev/null | head -15 | while read -r f; do echo "js_kb $(basename "$f"): $(( $(wc -c < "$f") / 1024 ))"; done
      fi ;;
  esac
}

lint_step() {
  local s body ro
  s="$(first_script lint lint:js lint:all eslint)"
  [ -z "$s" ] && { run_step lint "$PROJECT" ""; return; }
  body="$(script_of "$s")"
  if echo "$body" | grep -qE -- '--fix|--write|(^|[[:space:]])-w([[:space:]]|$)'; then
    # Read-only variant: same command without auto-fixing, binaries from node_modules/.bin.
    ro="$(echo "$body" | sed -E 's/[[:space:]]--fix(-dry-run)?(=[^[:space:]]+)?//g; s/--write/--check/g; s/(^|[[:space:]])-w([[:space:]]|$)/\1--check\2/g')"
    local path_prefix="./node_modules/.bin"
    [ -n "$REL" ] && path_prefix="$path_prefix:$(echo "$REL" | sed -E 's|[^/]+|..|g')/node_modules/.bin"
    run_step lint "$PROJECT" "sh -c $(printf '%q' "export PATH=\"$path_prefix:\$PATH\"; $ro")" "read-only variant of '$s': $ro"
  else
    run_step lint "$PROJECT" "$(run_script_cmd "$s")"
  fi
}

IFS=',' read -r -a steps <<< "$STEPS"
for step in "${steps[@]}"; do
  case "$step" in
    install) run_step install "$ROOT" "$(install_cmd)" ;;
    lint) lint_step ;;
    typecheck) s="$(first_script typecheck type-check check-types tsc flow flow:check)"; run_step typecheck "$PROJECT" "${s:+$(run_script_cmd "$s")}" ;;
    test)
      s="$(first_script test:ci test)"
      extra=""
      if [ -n "$s" ]; then
        body="$(script_of "$s")"
        if echo "$body" | grep -qE 'react-scripts test|craco test|react-app-rewired test|(^|[ /])jest( |$)' && ! echo "$body" | grep -q 'watchAll=false'; then extra="--watchAll=false"; fi
      fi
      run_step test "$PROJECT" "${s:+$(run_script_cmd "$s" "$extra")}" ;;
    build) s="$(first_script build build:prod)"; run_step build "$PROJECT" "${s:+$(run_script_cmd "$s")}" ;;
    storybook) s="$(first_script build-storybook storybook:build build:storybook)"; run_step storybook "$PROJECT" "${s:+$(run_script_cmd "$s")}" ;;
    *) echo "unknown step $step" >&2 ;;
  esac
done

echo
column -t -s $'\t' "$LOGDIR/summary.tsv" 2>/dev/null || cat "$LOGDIR/summary.tsv"
e2e="$(e2e_scripts)"; [ -n "$e2e" ] && echo "e2e scripts found, not run (list them in the report): $e2e"
echo "logs: $LOGDIR"
