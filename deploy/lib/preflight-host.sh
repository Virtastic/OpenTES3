#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-544: the host side of deploy/deploy-compose.sh's pre-flight. Run ON THE HOST
# (ssh HOST bash -s -- ARGS < this file), also by --dry-run: it only READS (sudo -n true, test -r,
# stat, find, docker compose config, docker image inspect, df). It writes nothing, prints no file
# contents, and prints one "KEY value" line per finding; deploy-compose.sh judges them.
#
#   preflight-host.sh SUDO ENGINE_DIR PEER_DIR CONFIG DATA_DIR BACKUP_DIR ENGINE_PREV PEER_PREV
#                     [COMPOSE_FILE]
#
#   SUDO     "sudo": privileged reads go through `sudo -n` (the ssh user is not the data owner:
#            config.toml and the secrets are owner-only, uid 1001). "none": read directly.
#   CONFIG   the config.toml the config check and the smoke read ('-': neither runs)
#   COMPOSE_FILE  the compose file name in each dir (--compose-file); '-' or absent: the dir's
#            docker-compose.prod.yml when present (the play.opentes3.com layout), else compose's
#            default file -- the same choice deploy-compose.sh makes for every compose call
#
# Output keys:
#   sudo ok|FAIL|none          images_engine <img>...   images_peer <img>...
#   file_engine <name>|default file_peer <name>|default
#   config ok|FAIL|none        data ok|FAIL             data_owner <uid:gid>|?
#   backup_dir exists <mode> <owner>|create             disk_kb <available KiB>|?
#   data_kb <KiB>|?            finding 2813: what the backup of step 5 will copy (tools/backup-sqlite.mjs, walk)
#   backup_cron present|none   OT3-1486: /etc/cron.d/opentes3-backup runs the off-box backup
#   prev <tag> <image id>|none
#   engine_pin_env <12 hex>|none|other   OT3-942: the engine pin the peer project's compose env
#                              sets (OPENTES3_ENGINE_PIN, else OMW_ENGINE_PIN; blank = none). The
#                              pin is not a secret; nothing else of the compose config is printed.
set -u

if [ $# -ne 8 ] && [ $# -ne 9 ]; then echo "usage: preflight-host.sh SUDO ENGINE_DIR PEER_DIR CONFIG DATA_DIR BACKUP_DIR ENGINE_PREV PEER_PREV [COMPOSE_FILE]" >&2; exit 2; fi
S="$1" ED="$2" PD="$3" CFG="$4" DD="$5" BD="$6" EP="$7" PP="$8" CF="${9:--}"

sud() { if [ "$S" = sudo ]; then sudo -n "$@"; else "$@"; fi; }

if [ "$S" = sudo ]; then
  if sudo -n true >/dev/null 2>&1; then echo "sudo ok"; else echo "sudo FAIL"; fi
else
  echo "sudo none"
fi

# The compose file deploy-compose.sh will use in a dir (empty: compose's own default).
compose_file() {
  if [ "$CF" != - ]; then echo "$CF"; elif [ -f "$1/docker-compose.prod.yml" ]; then echo docker-compose.prod.yml; fi
}
echo "file_engine $(f="$(compose_file "$ED")"; echo "${f:-default}")"
echo "file_peer $(f="$(compose_file "$PD")"; echo "${f:-default}")"

# The images each compose project runs. `config --images` (compose v2); the image: lines otherwise.
compose_images() {
  ( cd "$1" 2>/dev/null || exit 0
    f=(); cf="$(compose_file "$1")"; [ -z "$cf" ] || f=(-f "$cf")
    out="$(docker compose "${f[@]}" config --images 2>/dev/null)" \
      || out="$(docker compose "${f[@]}" config 2>/dev/null | sed -nE 's/^[[:space:]]+image:[[:space:]]*["'\'']?([^"'\'' ]+).*/\1/p')"
    printf '%s\n' "$out" | tr -s ' \n' ' ' | sed 's/^ //; s/ $//' )
}
echo "images_engine $(compose_images "$ED")"
echo "images_peer $(compose_images "$PD")"

compose_pin() {
  ( cd "$1" 2>/dev/null || { echo none; exit 0; }
    f=(); cf="$(compose_file "$1")"; [ -z "$cf" ] || f=(-f "$cf")
    cfg="$(docker compose "${f[@]}" config 2>/dev/null)" || { echo none; exit 0; }
    for n in OPENTES3_ENGINE_PIN OMW_ENGINE_PIN; do
      # environment as a map (KEY: value) or a list (- KEY=value); value quotes stripped
      v="$(printf '%s\n' "$cfg" | sed -nE "s/^[[:space:]]*(-[[:space:]]*)?[\"']?$n[\"']?[[:space:]]*[:=][[:space:]]*//p" | head -n1 | tr -d "\"' \r")"
      [ -n "$v" ] && [ "$v" != null ] || continue
      if printf '%s' "$v" | grep -Eq '^[0-9a-fA-F]{12}$'; then echo "$v"; else echo other; fi
      exit 0
    done
    echo none )
}
echo "engine_pin_env $(compose_pin "$PD")"

if [ "$CFG" = - ]; then
  echo "config none"
# The shell's own test, not /usr/bin/test: on the play.opentes3.com host `sudo -n test -r` on the
# owner-only config.toml (600, uid 1001) answers 1 while `sudo -n cat` and a shell-builtin test
# read it fine (2026-11-16 dry run), so the binary is not a reliable judge there.
elif sud sh -c 'test -r "$1" && test -s "$1"' _ "$CFG" 2>/dev/null; then
  echo "config ok"
else
  echo "config FAIL"
fi

if sud test -d "$DD" 2>/dev/null; then echo "data ok"; else echo "data FAIL"; fi
echo "data_owner $(sud stat -c %u:%g "$DD" 2>/dev/null || echo '?')"

if [ -d "$BD" ]; then
  echo "backup_dir exists $(stat -c '%a %U' "$BD" 2>/dev/null || echo '? ?')"
else
  echo "backup_dir create"
fi

root="$(docker info -f '{{.DockerRootDir}}' 2>/dev/null)"
kb="$(df -Pk "${root:-/}" 2>/dev/null | awk 'NR == 2 { print $4 }')"
echo "disk_kb ${kb:-?}"

# Finding 2813: the same files as walk() in server/tools/backup-sqlite.mjs; their sizes only, never what is in them. A file that goes
# away meanwhile is no matter; a data dir that cannot be listed at all is "?".
dkb="$(sud find "$DD" \( -name gamedata -o -path "$BD" -o -path "$DD/pre-restore-*" -o -path "$DD/.restore-*" \) -prune -o -type f ! -name navmesh.db ! -name openmw.log ! -name openmw.log.1 \
  ! -name '*-wal' ! -name '*-shm' ! -name '*-journal' -printf '%s\n' 2>/dev/null | awk '{ s += $1 } END { if (NR) printf "%.0f", s / 1024 }')"
echo "data_kb ${dkb:-?}"

# OT3-1486: is the hourly off-box backup installed (deploy/ops/offbox-backup-host.sh, cron.d)?
# Only the cron.d entry's NAME and whether it calls the script are read, never its REMOTE.
if sud grep -lqs 'opentes3-offbox-backup\|offbox-backup-host' /etc/cron.d/opentes3-backup 2>/dev/null; then
  echo "backup_cron present"
else
  echo "backup_cron none"
fi

for t in "$EP" "$PP"; do
  id="$(docker image inspect -f '{{.Id}}' "$t" 2>/dev/null)"
  echo "prev $t ${id:-none}"
done
exit 0
