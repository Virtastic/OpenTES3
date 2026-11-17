#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
# OT3-397: prove the OFF-BOX copy is fresh and restores. Run it from any machine that can read
# the bucket (weekly cron, and once before the playtest). It never touches the game host.
#
#   LIST_CMD='rclone lsf --format tp offsite:openmw-backups/'      # "time;path" per line
#   FETCH_CMD='rclone copyto offsite:openmw-backups/{} {dest}'     # {} = object name, {dest} = local file
#   deploy/ops/check-offbox-backup.sh [--max-age-min 180] [--drill]
#
# 1. lists the bucket, takes the newest sqlite-*.tar.gz, fails if it is older than --max-age-min
# 2. downloads it and checks that tar can read it
# 3. --drill: runs server/scripts/restore-drill.sh --from <archive>: restores it with
#    tools/restore-sqlite.mjs (a corrupt archive fails there) and boots each world in it on the
#    archive's own data (gateway layout, worlds/<id> + the shared stores), from this checkout.
#    Needs `npm ci` in server/ once, node 22 and curl.
# 4. checks erasures.jsonl was shipped (OT3-396) and prints its age
set -euo pipefail
MAX=180; DRILL=0
while (( $# )); do case "$1" in --max-age-min) MAX="$2"; shift;; --drill) DRILL=1;; esac; shift; done
: "${LIST_CMD:?set LIST_CMD}"; : "${FETCH_CMD:?set FETCH_CMD}"
here="$(cd "$(dirname "$0")/../.." && pwd)"
listing="$(eval "$LIST_CMD")"
newest="$(grep -E 'sqlite-.*\.tar\.gz' <<<"$listing" | sort | tail -1)"
[ -n "$newest" ] || { echo "FAIL: no sqlite-*.tar.gz in the bucket"; exit 1; }
name="${newest##*;}"
# OT3-322: the name comes from the bucket and reaches `eval` below: anything that can write an
# object there (the game host's backup credentials) could run commands on this machine. Only
# the shape backup-sqlite.mjs writes is accepted, and it is substituted shell-quoted.
if ! [[ "$name" =~ ^sqlite-[0-9A-Za-z.-]+\.tar\.gz$ ]]; then
  echo "FAIL: refusing an unexpected object name from the bucket: $(printf %q "$name")"; exit 1
fi
# sqlite-2026-11-13T16-07-00-123Z.tar.gz -> 2026-11-13T16:07:00Z
ts="$(sed -E 's/^sqlite-([0-9-]+)T([0-9]{2})-([0-9]{2})-([0-9]{2}).*/\1T\2:\3:\4Z/' <<<"$name")"
when="$(date -u -d "$ts" +%s 2>/dev/null || echo 0)"
now="$(date -u +%s)"
age=$(( (now - when) / 60 ))
if [ "$when" -eq 0 ]; then echo "WARN: could not parse the age of $name"; elif [ "$age" -gt "$MAX" ]; then echo "FAIL: newest archive $name is $age min old (max $MAX)"; exit 1; else echo "ok: newest archive $name is $age min old"; fi
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
dest="$tmp/$name"
qdest="$(printf %q "$dest")"; qname="$(printf %q "$name")"
cmd="${FETCH_CMD//\{dest\}/$qdest}"; eval "${cmd//\{\}/$qname}"
tar tzf "$dest" >/dev/null && echo "ok: archive readable ($(du -h "$dest" | cut -f1))"
if grep -q 'erasures.jsonl' <<<"$listing"; then echo "ok: erasures.jsonl present off-box"; else echo "WARN: no erasures.jsonl off-box (fine only if nobody was ever erased)"; fi
if [ "$DRILL" = 1 ]; then "$here/server/scripts/restore-drill.sh" --from "$dest"; fi
