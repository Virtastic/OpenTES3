#!/bin/sh
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
# OT3-304: the hourly OFF-BOX backup, run by root's cron ON THE GAME HOST (docs/RELEASE-2026-11-17.md
# section 9.2). The peer image has no rclone, so `backup-sqlite.mjs --ship` (which runs inside the
# container) cannot ship; this takes the snapshot in the container and ships it from the host with
# a pinned rclone image, so nothing is installed on a shared host.
#
#   /etc/cron.d/opentes3-backup:
#     17 * * * * root REMOTE=<remote>:<bucket>/sqlite/ /usr/local/sbin/opentes3-offbox-backup.sh >>/var/log/opentes3-backup.log 2>&1
#
#   env: REMOTE        rclone destination, e.g. opentes3-offsite:<bucket>/sqlite/   (required)
#        CONTAINER     the gateway+peer container (default opentes3-mp)
#        DATA_DIR      its /data on the host (default /opt/opentes3-mp/data)
#        RCLONE_CONF   directory holding rclone.conf (default /root/.config/rclone)
#        RCLONE_IMAGE  pinned rclone image (default rclone/rclone:1.68.2)
#        KEEP          local archives kept in <data>/backups (default 48)
# Exit nonzero = no archive off the box this hour (cron mails/logs it; BackupStale alerts later).
set -eu
: "${REMOTE:?set REMOTE (rclone destination)}"
CONTAINER="${CONTAINER:-opentes3-mp}"
DATA_DIR="${DATA_DIR:-/opt/opentes3-mp/data}"
RCLONE_CONF="${RCLONE_CONF:-/root/.config/rclone}"
RCLONE_IMAGE="${RCLONE_IMAGE:-rclone/rclone:1.68.2}"
KEEP="${KEEP:-48}"
rclone() {
  docker run --rm -v "$RCLONE_CONF:/config/rclone:ro" -v "$DATA_DIR:/data:ro" "$RCLONE_IMAGE" "$@"
}
out="$(docker exec "$CONTAINER" node tools/backup-sqlite.mjs --data /data --keep "$KEEP")"
printf '%s %s\n' "$(date -u +%FT%TZ)" "$out"
# "backup ok: N dbs -> /data/backups/sqlite-<time>.tar.gz (B bytes)"
archive="$(printf '%s\n' "$out" | sed -n 's|^backup ok: .* -> \(/data/backups/sqlite-[0-9A-Za-z.-]*\.tar\.gz\) .*|\1|p' | tail -n1)"
[ -n "$archive" ] || { echo "FAIL: no archive path in the backup output" >&2; exit 1; }
rclone copy "$archive" "$REMOTE"
# OT3-396: the erasure log travels apart from the archives (PRIVACY.md).
if [ -f "$DATA_DIR/erasures.jsonl" ]; then rclone copy /data/erasures.jsonl "$REMOTE"; fi
echo "$(date -u +%FT%TZ) shipped $(basename "$archive") to $REMOTE"
