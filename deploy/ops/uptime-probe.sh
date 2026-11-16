#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
# OT3-397: an uptime probe that runs OFF the game host (another VPS, a home box, a cron on a
# free-tier machine), so a dead host still pages. Prometheus on the same box cannot tell you the
# box is gone.
#
#   cron (every minute):  * * * * * PROBE_PATHS="/ /worlds" WORLD=vvardenfell /opt/opentes3/uptime-probe.sh https://play.example.com
#   env: ALERT_WEBHOOK  Slack/Discord-compatible URL ({"text": ...} POST); unset = log only
#        PROBE_PATHS    space-separated paths that must answer 2xx (default "/healthz")
#        WORLD          also require GET /worlds/<WORLD> to say "up":true and "recovering":false
#                       (the world process is running and a sim peer simulates it)
#        FAILS_BEFORE_ALERT (default 3)   STATE_DIR (default ~/.cache/opentes3-probe)
#
# OT3-304: behind the public engine Caddy (deploy/Caddyfile), /healthz is NOT proxied, so the
# old fixed "/healthz" probe failed on every run against the public site. Probe "/ /worlds"
# (and WORLD) there; "/healthz" stays the default for a probe that reaches the gateway directly.
#
# Alerts once when FAILS_BEFORE_ALERT consecutive probes fail, and once more on recovery.
set -u
BASE="${1:?usage: uptime-probe.sh <https://host>}"
BASE="${BASE%/}"
N="${FAILS_BEFORE_ALERT:-3}"
DIR="${STATE_DIR:-$HOME/.cache/opentes3-probe}"
PATHS="${PROBE_PATHS:-/healthz}"
mkdir -p "$DIR"
fails=$(cat "$DIR/fails" 2>/dev/null || echo 0)
alerted=$(cat "$DIR/alerted" 2>/dev/null || echo 0)
say() {
  echo "$(date -u +%FT%TZ) $*"
  [ -n "${ALERT_WEBHOOK:-}" ] && curl -fsS -m 10 -H 'content-type: application/json' \
    -d "{\"text\": \"$*\"}" "$ALERT_WEBHOOK" >/dev/null 2>&1
  return 0
}
why=""
for p in $PATHS; do
  curl -fsS -m 10 -o /dev/null "$BASE$p" 2>/dev/null || { why="$p did not answer 2xx"; break; }
done
if [ -z "$why" ] && [ -n "${WORLD:-}" ]; then
  # Captured first: under pipefail, curl | grep -q can fail on a match (AGENTS.md "Curl traps").
  body="$(curl -fsS -m 10 "$BASE/worlds/$WORLD" 2>/dev/null)" || body=""
  if [ -z "$body" ]; then why="/worlds/$WORLD did not answer"
  elif ! grep -q '"up":true' <<<"$body"; then why="world $WORLD is not up"
  elif grep -q '"recovering":true' <<<"$body"; then why="world $WORLD has no sim peer (recovering)"
  fi
fi
if [ -z "$why" ]; then
  if [ "$alerted" = 1 ]; then say "OpenTES3 $BASE is back up"; fi
  echo 0 > "$DIR/fails"; echo 0 > "$DIR/alerted"; exit 0
fi
echo "$(date -u +%FT%TZ) probe failed: $why"
fails=$((fails + 1)); echo "$fails" > "$DIR/fails"
if [ "$fails" -ge "$N" ] && [ "$alerted" != 1 ]; then
  say "OpenTES3 $BASE has failed $fails probes in a row: $why"; echo 1 > "$DIR/alerted"
fi
exit 1
