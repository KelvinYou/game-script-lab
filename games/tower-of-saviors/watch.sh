#!/bin/sh
# One line per problem in runlog.jsonl: a stop, or a turn that left the enemy bar (almost) untouched (shield: 1 damage).
tail -n0 -F "$(dirname "$0")/runlog.jsonl" |
  grep --line-buffered -E '"stop":|"dmgPct":(0|1|-[0-9]+)[,}]' |
  sed -l -E 's/"(path|board|samples|text|team|ms)":(\[[^]]*(\][^]]*)?\]\]?|\{[^}]*\}|"[^"]*"),?//g' |
  awk '{ print substr($0, 1, 260); fflush() }'
