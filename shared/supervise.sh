#!/bin/sh
# Run one game loop with no agent watching it (0 tokens); a Mac notification says when it ends.
#   sh shared/supervise.sh <game> start <run.mjs args...> | status | stop
root=$(cd "$(dirname "$0")/.." && pwd)
game=$1; action=${2:-status}
[ -d "$root/games/$game" ] || { echo "usage: supervise.sh <game> start <args...> | status | stop"; exit 2; }
shift; [ $# -gt 0 ] && shift
out=${SUPERVISE_DIR:-$root/output/supervise}; mkdir -p "$out"
log=$out/$game.log; pidfile=$out/$game.pid
# The loop is a grandchild (caffeinate → sh → node): stop walks the whole tree.
tree() { for c in $(pgrep -P "$1"); do tree "$c"; done; kill "$1" 2>/dev/null; }
running() { [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; }
case $action in
  start)
    running && { echo "already running (pid $(cat "$pidfile"))"; exit 1; }
    cd "$root" || exit 1
    nohup caffeinate -i sh -c '
      root=$0; log=$1; pidfile=$2; game=$3; shift 3
      ${RUNNER:-node "$root/run.mjs"} "$game" "$@" >"$log" 2>&1
      code=$?; rm -f "$pidfile"
      ${NOTIFY:-osascript} -e "display notification \"$game ended (exit $code)\" with title \"Game Script Lab\""
    ' "$root" "$log" "$pidfile" "$game" "$@" </dev/null >/dev/null 2>&1 &
    echo $! >"$pidfile"; echo "started (pid $!), log: $log" ;;
  status) running && echo running || echo "not running"; [ -f "$log" ] && tail -1 "$log" | cut -c1-200 ;;
  stop)
    running && tree "$(cat "$pidfile")"
    rm -f "$pidfile"; echo stopped ;;
  *) echo "unknown action: $action"; exit 2 ;;
esac
