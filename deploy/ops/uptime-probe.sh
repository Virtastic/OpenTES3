#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
# OT3-397: an uptime probe that runs OFF the game host (another VPS, a home box, a cron on a
# free-tier machine), so a dead host still pages. Prometheus on the same box cannot tell you the
# box is gone.
#
#   cron (every minute):  * * * * * /opt/opentes3/uptime-probe.sh https://play.example.com
#   env: ALERT_WEBHOOK  Slack/Discord-compatible URL ({"text": ...} POST); unset = log only
#        FAILS_BEFORE_ALERT (default 3)   STATE_DIR (default ~/.cache/opentes3-probe)
#
# Alerts once when FAILS_BEFORE_ALERT consecutive probes fail, and once more on recovery.
set -u
BASE="${1:?usage: uptime-probe.sh <https://host>}"
N="${FAILS_BEFORE_ALERT:-3}"
DIR="${STATE_DIR:-$HOME/.cache/opentes3-probe}"
mkdir -p "$DIR"
fails=$(cat "$DIR/fails" 2>/dev/null || echo 0)
alerted=$(cat "$DIR/alerted" 2>/dev/null || echo 0)
say() {
  echo "$(date -u +%FT%TZ) $*"
  [ -n "${ALERT_WEBHOOK:-}" ] && curl -fsS -m 10 -H 'content-type: application/json' \
    -d "{\"text\": \"$*\"}" "$ALERT_WEBHOOK" >/dev/null 2>&1
  return 0
}
if curl -fsS -m 10 -o /dev/null "$BASE/healthz"; then
  if [ "$alerted" = 1 ]; then say "OpenTES3 $BASE is back up"; fi
  echo 0 > "$DIR/fails"; echo 0 > "$DIR/alerted"; exit 0
fi
fails=$((fails + 1)); echo "$fails" > "$DIR/fails"
if [ "$fails" -ge "$N" ] && [ "$alerted" != 1 ]; then
  say "OpenTES3 $BASE has failed $fails health probes in a row"; echo 1 > "$DIR/alerted"
fi
exit 1
