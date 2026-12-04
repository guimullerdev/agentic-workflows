#!/usr/bin/env bash
# Render smoke test: starts the dev server (or serves the build folder), waits until it answers,
# fetches the page and its first script, checks the compile log, then stops the server.
# A browser check (console errors, blank page) is up to the caller: with --keep the server stays up
# and its PID is printed, so the caller can open the URL in a browser and kill the PID afterwards.
#
# Usage: smoke-render.sh <project-dir> <label> --out <artifacts-dir>
#                        [--node-cmd "<prefix>"] [--port 3999] [--timeout 240] [--mode dev|build] [--keep]
# Writes <out>/logs/<label>/smoke.log, smoke.html and smoke.result.txt. Exit 0 = page served.
set -uo pipefail

PROJECT="$(cd "$1" && pwd)"; LABEL="$2"; shift 2
OUT=""; NODE_CMD=""; PORT=3999; TIMEOUT=240; MODE=""; KEEP=0
while [ $# -gt 0 ]; do
  case "$1" in
    --out) OUT="$2"; shift 2 ;;
    --node-cmd) NODE_CMD="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --timeout) TIMEOUT="$2"; shift 2 ;;
    --mode) MODE="$2"; shift 2 ;;
    --keep) KEEP=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$OUT" ] || { echo "--out <artifacts-dir> is required" >&2; exit 2; }
LOGDIR="$OUT/logs/$LABEL"; mkdir -p "$LOGDIR"; LOG="$LOGDIR/smoke.log"; RES="$LOGDIR/smoke.result.txt"
cd "$PROJECT" || exit 2
export BROWSER=none PORT HUSKY=0 FORCE_COLOR=0
script_of() { node -e 'const s=(require("./package.json").scripts||{})[process.argv[1]];if(s)process.stdout.write(s)' "$1" 2>/dev/null; }
pm_run() { if [ -f pnpm-lock.yaml ]; then echo "pnpm run $1"; elif [ -f yarn.lock ] || [ -f ../yarn.lock ] || [ -f ../../yarn.lock ]; then echo "yarn $1"; else echo "npm run $1"; fi; }

CMD=""
if [ "$MODE" != "build" ]; then
  for s in start dev serve start:dev; do
    if [ -n "$(script_of "$s")" ]; then CMD="$(pm_run "$s")"; MODE=dev; break; fi
  done
fi
if [ -z "$CMD" ]; then
  for d in build dist out; do
    if [ -f "$d/index.html" ]; then CMD="python3 -m http.server $PORT --bind 127.0.0.1 --directory $d"; MODE=build; break; fi
  done
fi
[ -n "$CMD" ] || { echo "result: not run (no start/dev script and no build/index.html)" | tee "$RES"; exit 3; }
[ "$MODE" = build ] && NODE_CMD=""   # python serves static files, no Node needed

echo "▶ smoke ($MODE): $CMD (port $PORT)"
set -m
( eval "$NODE_CMD $CMD" ) > "$LOG" 2>&1 < /dev/null &
PID=$!
set +m
disown "$PID" 2>/dev/null   # no job-status noise; the server may outlive this script with --keep
stop() { kill -TERM -- "-$PID" 2>/dev/null; sleep 2; kill -KILL -- "-$PID" 2>/dev/null; }

URL="http://127.0.0.1:$PORT/"; waited=0; status=""
while [ "$waited" -lt "$TIMEOUT" ]; do
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  found="$(grep -oE 'https?://(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::\]):[0-9]+' "$LOG" | head -1 | sed -E 's#(0\.0\.0\.0|\[::\]|localhost)#127.0.0.1#')"
  [ -n "$found" ] && URL="$found/"
  status="$(curl -s -o "$LOGDIR/smoke.html" -w '%{http_code}' --max-time 5 "$URL" 2>/dev/null)"
  [ "$status" = "200" ] && grep -qiE 'compiled|ready|webpack|serving|listening|local:|http' "$LOG" 2>/dev/null && break
  [ "$status" = "200" ] && [ "$MODE" = build ] && break
  sleep 3; waited=$((waited + 3))
done
sleep 2  # let the first compile finish writing its messages

compile_errors="$(grep -iE 'failed to compile|module not found|error in |ERR_OSSL|digital envelope|SyntaxError|Cannot find module' "$LOG" | grep -vE '^> |^\$ ' | head -10)"
[ "$status" = "000" ] && status=""
root_div="$(grep -oiE '<div id="(root|app)"' "$LOGDIR/smoke.html" 2>/dev/null | head -1)"
script_src="$(grep -oiE '<script[^>]+src="[^"]+"' "$LOGDIR/smoke.html" 2>/dev/null | head -1 | sed -E 's/.*src="([^"]+)".*/\1/')"
script_status=""
if [ -n "$script_src" ]; then
  case "$script_src" in http*) s_url="$script_src" ;; /*) s_url="${URL%/}$script_src" ;; *) s_url="$URL$script_src" ;; esac
  script_status="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$s_url" 2>/dev/null)"
fi

{
  echo "mode: $MODE"
  echo "command: $CMD"
  echo "url: $URL"
  echo "http_status: ${status:-no answer}"
  echo "waited_seconds: $waited"
  echo "root_element: ${root_div:-not found}"
  echo "first_script: ${script_src:-none} → ${script_status:-n/a}"
  echo "compile_errors:"; echo "${compile_errors:-  none}"
  if [ "$status" = "200" ] && [ -z "$compile_errors" ]; then echo "result: served"; else echo "result: FAILED"; fi
  echo "note: HTTP-level check only. Runtime errors need a browser: open the URL (built-in browser) and read the console."
} > "$RES"
cat "$RES"

if [ "$KEEP" = 1 ] && [ "$status" = "200" ]; then
  echo "server kept running: PID $PID (process group). Stop it with: kill -TERM -- -$PID"
else
  stop
fi
[ "$status" = "200" ] && [ -z "$compile_errors" ]
