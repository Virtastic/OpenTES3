#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
#
# Keeps what the game's two containers logged (OT3-2245). They log to journald, which holds 4 GB for the whole machine:
# with 200 players that is less than half a day. Run it every hour as root ON THE HOST (docs/RELEASE-2026-12-25.md 5.8):
# it writes what is new since the last run, compressed, and changes nothing else.
#
#   save-logs.sh [dir]        default /opt/opentes3-mp/logs
#
# The files hold players' names and addresses: only root can read them. They are deleted after KEEP_DAYS, and the oldest
# go first when they pass MAX_MB together. With less than MIN_FREE_MB free it writes nothing and says so: the players'
# records need the disk more. Nothing is skipped then; the next run starts where the last good one ended.
set -euo pipefail
umask 077
DIR=${1:-/opt/opentes3-mp/logs}
CONTAINERS=${CONTAINERS:-opentes3-mp opentes3}
KEEP_DAYS=${KEEP_DAYS:-14} MAX_MB=${MAX_MB:-3000} MIN_FREE_MB=${MIN_FREE_MB:-3000}

mkdir -p "$DIR"
chmod 700 "$DIR"
exec 9>"$DIR/.lock"
flock -n 9 || { echo "save-logs: another run is still busy" >&2; exit 0; }

find "$DIR" -maxdepth 1 -name '*.log.gz' -mtime +"$KEEP_DAYS" -delete
used() { find "$DIR" -maxdepth 1 -name '*.log.gz' -printf '%s\n' | awk '{ n += $1 } END { printf "%d", n / 1048576 }'; }
while [ "$(used)" -gt "$MAX_MB" ]; do
  rm -f -- "$(find "$DIR" -maxdepth 1 -name '*.log.gz' -printf '%T@ %p\n' | sort -n | head -n 1 | cut -d' ' -f2-)"
done

free=$(df -Pm "$DIR" | awk 'NR == 2 { print $4 }')
if [ "$free" -lt "$MIN_FREE_MB" ]; then
  echo "save-logs: only $free MB free, nothing saved" >&2
  exit 1
fi

now=$(date -u +%Y-%m-%dT%H%M%SZ)
failed=0
for c in $CONTAINERS; do
  cur=$DIR/.$c.cursor out=$DIR/$c-$now.log.gz
  rm -f "$cur.new" "$out.part"
  [ ! -f "$cur" ] || cp "$cur" "$cur.new"
  if journalctl CONTAINER_NAME="$c" --cursor-file="$cur.new" -o cat --no-pager -q | gzip > "$out.part"; then
    # The file first, then the place it ends: a stop in between saves some lines twice, never none.
    if [ "$(gzip -dc "$out.part" | head -c 1 | wc -c)" -gt 0 ]; then mv "$out.part" "$out"; else rm -f "$out.part"; fi
    [ ! -f "$cur.new" ] || mv "$cur.new" "$cur"
  else
    echo "save-logs: $c not saved" >&2
    rm -f "$cur.new" "$out.part"
    failed=1
  fi
done
exit "$failed"
