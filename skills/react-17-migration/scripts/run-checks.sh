#!/usr/bin/env bash
# Runs install / lint / test / build in a project with logs, exit codes, durations and extracted
# metrics, so a baseline and a post-migration run can be compared line by line.
#
# Usage:
#   run-checks.sh <project-dir> <label> --out <artifacts-dir>
#                 [--steps install,lint,test,build] [--install frozen|plain]
#                 [--node-cmd "<command prefix that selects Node>"]
#
#   --node-cmd examples (the command is run through eval, so a prefix may chain commands):
#     "fnm exec --using=14 --"          "volta run --node 14 --"        "mise exec node@14 --"
#     "source ~/.nvm/nvm.sh >/dev/null && nvm exec 14"
#     "docker run --rm -e CI=true -v $PWD:/app -w /app node:14"
#
# Writes <out>/logs/<label>/<step>.log, <step>.metrics.txt and summary.tsv. Always exits 0:
# the summary carries each step's exit code. Never commits, never touches anything outside
# <project-dir> and <out>.
set -uo pipefail

PROJECT="$(cd "$1" && pwd)"; LABEL="$2"; shift 2
STEPS="install,lint,test,build"; INSTALL_MODE="frozen"; NODE_CMD=""; OUT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --steps) STEPS="$2"; shift 2 ;;
    --install) INSTALL_MODE="$2"; shift 2 ;;
    --node-cmd) NODE_CMD="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$OUT" ] || { echo "--out <artifacts-dir> is required" >&2; exit 2; }
LOGDIR="$OUT/logs/$LABEL"; mkdir -p "$LOGDIR"
cd "$PROJECT" || exit 2
export CI=true
export BROWSER=none

if [ -f pnpm-lock.yaml ]; then PM=pnpm
elif [ -f yarn.lock ]; then if [ -f .yarnrc.yml ]; then PM=yarn-berry; else PM=yarn; fi
else PM=npm; fi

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
    npm:frozen) if [ -f package-lock.json ] || [ -f npm-shrinkwrap.json ]; then echo "npm ci --no-audit --no-fund"; else echo "npm install --no-audit --no-fund"; fi ;;
    npm:plain) echo "npm install --no-audit --no-fund" ;;
    yarn:frozen) echo "yarn install --frozen-lockfile --non-interactive" ;;
    yarn:plain) echo "yarn install --non-interactive" ;;
    yarn-berry:frozen) echo "yarn install --immutable" ;;
    yarn-berry:plain) echo "yarn install" ;;
    pnpm:frozen) echo "pnpm install --frozen-lockfile" ;;
    pnpm:plain) echo "pnpm install" ;;
  esac
}

printf 'step\texit\tseconds\tcommand\n' > "$LOGDIR/summary.tsv"
{
  echo "label: $LABEL"
  echo "date: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "package_manager: $PM"
  echo "node_cmd: ${NODE_CMD:-<none>}"
  echo "node: $(eval "$NODE_CMD node -v" 2>&1 | tail -1)"
  echo "npm: $(eval "$NODE_CMD npm -v" 2>&1 | tail -1)"
  case "$PM" in yarn|yarn-berry) echo "yarn: $(eval "$NODE_CMD yarn -v" 2>&1 | tail -1)" ;; pnpm) echo "pnpm: $(eval "$NODE_CMD pnpm -v" 2>&1 | tail -1)" ;; esac
  echo "git_head: $(git rev-parse --short HEAD 2>/dev/null)"
} > "$LOGDIR/env.txt"

run_step() {
  local step="$1" cmd="$2" log="$LOGDIR/$1.log" start end code
  if [ -z "$cmd" ]; then printf '%s\tskipped\t0\t(no script)\n' "$step" >> "$LOGDIR/summary.tsv"; return; fi
  echo "▶ $step: $cmd"
  start=$(date +%s)
  eval "$NODE_CMD $cmd" > "$log" 2>&1 < /dev/null
  code=$?
  end=$(date +%s)
  printf '%s\t%s\t%s\t%s\n' "$step" "$code" "$((end - start))" "$cmd" >> "$LOGDIR/summary.tsv"
  echo "  exit $code in $((end - start))s → $log"
  metrics "$step" "$log" > "$LOGDIR/$step.metrics.txt" 2>/dev/null
}

metrics() {
  local step="$1" log="$2"
  case "$step" in
    install)
      echo "peer_warnings: $(grep -ciE 'peer dep|ERESOLVE|incorrect peer|unmet peer|YN0060|YN0002' "$log")"
      grep -iE 'peer dep|ERESOLVE|incorrect peer|unmet peer|YN0060|YN0002|could not resolve|conflicting peer' "$log" | sed 's/^[[:space:]]*//' | sort -u | head -60
      echo "deprecated: $(grep -ci 'deprecated' "$log")"
      grep -iE 'gyp ERR|node-sass|binding|EBADENGINE|Unsupported engine|ERR_OSSL' "$log" | sort -u | head -20 ;;
    lint)
      grep -E '✖ [0-9]+ problems?|[0-9]+ errors?,? (and )?[0-9]+ warnings?|problems? \(' "$log" | tail -3
      echo "error_lines: $(grep -cE '^\s+[0-9]+:[0-9]+\s+error' "$log")"
      echo "warning_lines: $(grep -cE '^\s+[0-9]+:[0-9]+\s+warning' "$log")" ;;
    test)
      grep -E '^(Test Suites|Tests|Snapshots):' "$log" | tail -3
      grep -E '[0-9]+ (passing|failing|pending)' "$log" | tail -3
      echo "react_warnings: $(grep -c 'Warning: ' "$log")"
      echo "--- top React warnings (count, first words) ---"
      grep -oE 'Warning: [^.%(]{0,90}' "$log" | sort | uniq -c | sort -rn | head -25
      echo "--- failing tests ---"
      grep -E '^\s*(●|✕|FAIL )' "$log" | sed 's/^[[:space:]]*//' | sort -u | head -60 ;;
    build)
      grep -iE 'compiled successfully|compiled with warnings|failed to compile|build failed|error|ERR_OSSL|digital envelope' "$log" | head -20
      for d in build dist out; do [ -d "$PROJECT/$d" ] && echo "size_kb $d: $(du -sk "$PROJECT/$d" | cut -f1)"; done
      find "$PROJECT/build/static/js" "$PROJECT/dist" -maxdepth 2 -name '*.js' -size +1k 2>/dev/null | head -15 | while read -r f; do echo "js_kb $(basename "$f"): $(( $(wc -c < "$f") / 1024 ))"; done ;;
  esac
}

IFS=',' read -r -a steps <<< "$STEPS"
for step in "${steps[@]}"; do
  case "$step" in
    install) run_step install "$(install_cmd)" ;;
    lint) s="$(first_script lint lint:js lint:all eslint)"; run_step lint "${s:+$(run_script_cmd "$s")}" ;;
    test)
      s="$(first_script test:ci test)"
      extra=""
      if [ -n "$s" ]; then
        body="$(script_of "$s")"
        if echo "$body" | grep -qE 'react-scripts test|craco test|react-app-rewired test|(^|[ /])jest( |$)' && ! echo "$body" | grep -q 'watchAll=false'; then extra="--watchAll=false"; fi
      fi
      run_step test "${s:+$(run_script_cmd "$s" "$extra")}" ;;
    build) s="$(first_script build build:prod)"; run_step build "${s:+$(run_script_cmd "$s")}" ;;
    *) echo "unknown step $step" >&2 ;;
  esac
done

echo
column -t -s $'\t' "$LOGDIR/summary.tsv" 2>/dev/null || cat "$LOGDIR/summary.tsv"
echo "logs: $LOGDIR"
