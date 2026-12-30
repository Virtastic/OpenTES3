#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# Finding 2834: is there play the running game could not save? It is only in the server's memory then, and a stop loses it.
# Run ON THE HOST by deploy/deploy-compose.sh (before anything is shipped, and again just before the stop). It only reads:
# docker compose ps, docker logs, /status inside the container. It prints one line, never a line of the log:
#
#   ok                nothing failed to be saved in the last three minutes
#   none              no game runs here: nothing to lose
#   unsaved <what>    a number of characters and places, or how many failed saves and when the last one was
#   unknown <why>     nobody could say
#
#   unsaved-host.sh PEER_DIR [COMPOSE_FILE|-]
set -u
cd "${1:?PEER_DIR}" 2>/dev/null || { echo "unknown: no folder $1"; exit 0; }
CF="${2:--}" f=()
if [ "$CF" != - ]; then f=(-f "$CF"); elif [ -f docker-compose.prod.yml ]; then f=(-f docker-compose.prod.yml); fi
c="$(docker compose "${f[@]}" ps -q 2>/dev/null)" || { echo "unknown: docker does not answer"; exit 0; }
c="${c%%$'\n'*}"
[ -n "$c" ] || { echo none; exit 0; }

# The same as FAILED in deploy/ops/night-watch.sh: every way a save can fail. The server tries again every 45 seconds, so while it lasts
# there is always a newer one.
FAILED='"event":"(players\.(flush_failed|batch_with_failed|doc_unsavable|sweep_failed)|accounts\.(slot_)?flush_failed|persist\.intent_failed|world\.((cell|global)_flush|cells_together|kill_write)_failed|cells\.sweep_failed|records\.flush_failed|sqlite\.corrupt)"'

# A build with OT3-3767 says it itself: characters and places whose last write failed. A missing field is an older build, not a zero.
said="$(timeout 20 docker exec "$c" sh -c 'b="${OPENTES3_BASE_PORT:-${OMW_BASE_PORT:-9000}}"; for i in 0 1 2 3; do wget -qO- -T 3 "http://127.0.0.1:$((b + i))/status"; done' 2>/dev/null </dev/null \
  | grep -oE '"unsaved":\{[^}]*\}')"
if [ -n "$said" ]; then
  total() { printf '%s\n' "$said" | grep -oE "\"$1\":[0-9]+" | awk -F: '{ s += $2 } END { printf "%d", s }'; }
  chars="$(total characters)" places="$(total places)"
  if [ "$chars" != 0 ] || [ "$places" != 0 ]; then echo "unsaved $chars characters and $places places"; exit 0; fi
  # Both are on the disk: what failed before that is over. The rest it does not count.
  FAILED='"event":"(accounts\.(slot_)?flush_failed|persist\.intent_failed|records\.flush_failed|sqlite\.corrupt)"'
fi
# From the start of the line: a chat that quotes such a line is none.
HEAD='^\{"ts":"[^"]*","level":"[a-z]+",'
lines="$(timeout 30 docker logs --since 3m "$c" 2>&1 </dev/null | grep -aoE "$HEAD(\"event\":\"world\.minute\"|$FAILED)"; exit "${PIPESTATUS[0]}")" \
  || { echo "unknown: docker cannot read the log of the game"; exit 0; }
bad="$(printf '%s\n' "$lines" | grep -cvE '"world\.minute"|^$')"
if [ "$bad" != 0 ]; then
  last="$(printf '%s\n' "$lines" | grep -vE '"world\.minute"|^$' | tail -n 1 | grep -oE 'T[0-9:]{8}')"
  echo "unsaved $bad failed saves in the last three minutes, the last at ${last#T} UTC"
elif [ -z "$lines" ]; then
  # A game that has only just started has not written its first line of the minute: an update that goes on after it was cut off.
  up="$(date -u -d "$(docker inspect -f '{{.State.StartedAt}}' "$c" 2>/dev/null)" +%s 2>/dev/null)" || up=""
  if [ -n "$up" ] && [ $(( $(date +%s) - up )) -lt 120 ]; then echo ok; exit 0; fi
  echo "unknown: the game has written no line in the last three minutes that can be read"
else echo ok; fi
