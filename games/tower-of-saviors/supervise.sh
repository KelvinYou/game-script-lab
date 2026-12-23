#!/bin/sh
# Run the bot with no AI watching it (0 tokens). A Mac notification says when it needs one.
#   sh games/tower-of-saviors/supervise.sh start | stop | status
# A screen it got stuck on is retried once. A fight it cannot damage is never retried (owner rule: no 1-damage loops).
dir=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$dir/../.." && pwd)
log=$dir/screenshots/supervise.log
pidfile=$dir/screenshots/supervise.pid
BOT_CMD=${BOT_CMD:-"node run.mjs tower-of-saviors auto 1500 full"}
NOTIFY=${NOTIFY:-osascript}
STAYON=${STAYON:-"adb -s ${TOS_SERIAL:-$(adb devices | awk '$2=="device"{print $1; exit}')} shell svc power stayon"}

running() { [ -f "$pidfile" ] && kill -0 "$(cat "$pidfile")" 2>/dev/null; }

loop() {
  cd "$root" || exit 1
  $STAYON true >/dev/null 2>&1
  retried=0
  while :; do
    started=$(date +%s)
    out=$($BOT_CMD 2>&1)
    printf '%s\n%s\n' "== $(date '+%F %T')" "$(printf '%s' "$out" | tail -15)" >>"$log"
    reason=$(printf '%s\n' "$out" | grep '^STOPPED:' | tail -1)
    [ -n "$reason" ] || reason="STOPPED: $(printf '%s\n' "$out" | tail -1)"
    [ $(($(date +%s) - started)) -gt 300 ] && retried=0
    case $reason in
      *"stuck on"*) if [ $retried = 0 ]; then retried=1; continue; fi ;;
    esac
    break
  done
  $STAYON false >/dev/null 2>&1
  printf '%s\n' "$reason" >"$dir/screenshots/last-stop.txt"
  msg=$(printf '%s' "$reason" | tr -d '"\\' | cut -c1-180)
  $NOTIFY -e "display notification \"$msg\" with title \"神魔之塔 停了\" sound name \"Glass\""
  rm -f "$pidfile"
}

case ${1:-status} in
  start)
    running && { echo "already running (pid $(cat "$pidfile"))"; exit 1; }
    mkdir -p "$dir/screenshots"
    rm -f "$dir/screenshots/last-stop.txt"   # the board alerts while this file exists
    nohup caffeinate -i sh "$0" loop </dev/null >/dev/null 2>&1 &
    echo $! >"$pidfile"
    echo "started (pid $!), log: $log" ;;
  loop) loop ;;
  stop)
    running && kill "$(cat "$pidfile")"
    pkill -f "$dir/supervise.sh loop"
    pkill -f "run.mjs tower-of-saviors auto"
    pkill -f "tower-of-saviors/run.mjs auto"
    $STAYON false >/dev/null 2>&1
    rm -f "$pidfile"
    echo stopped ;;
  status)
    running && echo "running (pid $(cat "$pidfile"))" || echo "not running"
    [ -f "$dir/screenshots/last-stop.txt" ] && cat "$dir/screenshots/last-stop.txt" ;;
esac
