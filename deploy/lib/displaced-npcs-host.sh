#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-876: the host side of deploy-compose.sh step 5b (--displaced-npcs). Run ON THE HOST
# (ssh HOST bash -s -- ARGS < this file) while both projects are STOPPED and after step 5's cold
# backup. It runs server/tools/displaced-npcs.mjs from the peer image about to ship:
#
#   report  a DRY RUN on a COPY: the world databases are extracted from step 5's data tarball into
#           a scratch dir under BACKUP_DIR and checked there (read-only open). The live data dir is
#           mounted read-only and only for the game data. Writes the JSON report to
#           BACKUP_DIR/displaced-npcs-<stamp>.json (mode 600); the summary goes to the deploy log.
#           Nothing in the data dir changes.
#   apply   the report first, then --apply on the stopped data dir: only the flagged content refs
#           placed in their own cell (REFS: comma-separated refKeys c:<index>:<file>, or "all"),
#           x/y/z back to the ESM placement, one transaction per world. The tool's own pre-apply
#           copy goes to BACKUP_DIR/displaced-<stamp>-pre/ (beside step 5's backups, out of the
#           data dir). It refuses a world.db with a non-empty -wal (the server did not stop
#           cleanly) and a world that stores no content list.
#
#   displaced-npcs-host.sh MODE SUDO PEER_CID PEER_IMAGE DATA_DIR BACKUP_DIR TARBALL STAMP REFS
#
# Exit 0 = done (findings or not), non-zero = it did not run or the tool refused; the deploy only
# warns about it (the NPC reset is independent of the release). Every container runs as the data
# dir's owner, with no network.
set -uo pipefail

if [ $# -ne 9 ]; then echo "usage: displaced-npcs-host.sh MODE SUDO PEER_CID PEER_IMAGE DATA_DIR BACKUP_DIR TARBALL STAMP REFS" >&2; exit 2; fi
MODE="$1" S="$2" CID="$3" IMG="$4" DD="$5" BD="$6" TARBALL="$7" STAMP="$8" REFS="$9"
case "$MODE" in report|apply) ;; *) echo "displaced-npcs: MODE must be report or apply" >&2; exit 2 ;; esac

sud() { if [ "$S" = sudo ]; then sudo -n "$@"; else "$@"; fi; }

owner="$(sud stat -c %u:%g "$DD" 2>/dev/null)" || { echo "displaced-npcs: cannot stat $DD" >&2; exit 1; }
scratch="$BD/displaced-$STAMP"
report="$BD/displaced-npcs-$STAMP.json"
# The extracted copy holds world state only, but it is still the players' world: remove it on
# every path, keep only the report.
trap 'sud rm -rf -- "$scratch"' EXIT

sud install -d -m 700 -o "${owner%:*}" -g "${owner#*:}" "$scratch" || { echo "displaced-npcs: cannot create $scratch" >&2; exit 1; }
# Only the world databases (and a -wal/-shm, if a world had one) of step 5's cold tarball.
if ! sud tar -tzf "$TARBALL" | grep -q '/world\.db$'; then
  echo "displaced-npcs: no world.db in $TARBALL; nothing to check"
  exit 0
fi
# tar exits 2 when a -wal/-shm pattern matches nothing (the usual case after a clean stop).
sud tar -xzf "$TARBALL" -C "$scratch" --wildcards '*/world.db' '*/world.db-wal' '*/world.db-shm' 2>/dev/null
if ! sud find "$scratch" -name world.db -type f | grep -q .; then
  echo "displaced-npcs: could not extract the world databases from $TARBALL" >&2
  exit 1
fi
sud chown -R "$owner" "$scratch"

# --volumes-from :ro gives the game data at /data/gamedata exactly as the peer mounts it.
echo "    dry run on a copy of the world databases ($scratch, from $(basename "$TARBALL"))"
if ! docker run --rm --network none --user "$owner" --volumes-from "$CID:ro" -v "$scratch:/scratch" \
     --entrypoint node "$IMG" tools/displaced-npcs.mjs /scratch --data-files /data/gamedata \
     | sud sh -c 'umask 077 && cat > "$1"' _ "$report"; then
  echo "displaced-npcs: the dry run failed (above)" >&2
  exit 1
fi
sud chmod 600 "$report"
echo "    report: $report (JSON: every flagged entry, its refKey, saved and ESM position, action)"

[ "$MODE" = apply ] || exit 0

args=(tools/displaced-npcs.mjs /data --data-files /data/gamedata --apply --backup-dir "/backups/displaced-$STAMP-pre")
[ "$REFS" = all ] || args+=(--refs "$REFS")
echo "    APPLY on the stopped data dir ($DD), refs: $REFS; pre-apply copy: $BD/displaced-$STAMP-pre/"
if ! docker run --rm --network none --user "$owner" --volumes-from "$CID" -v "$BD:/backups" \
     --entrypoint node "$IMG" "${args[@]}" \
     | sud sh -c 'umask 077 && cat > "$1"' _ "$BD/displaced-npcs-$STAMP-applied.json"; then
  echo "displaced-npcs: --apply did not run or was refused (above); the data dir is as it was" >&2
  exit 1
fi
sud chmod 600 "$BD/displaced-npcs-$STAMP-applied.json"
echo "    applied: $BD/displaced-npcs-$STAMP-applied.json"
