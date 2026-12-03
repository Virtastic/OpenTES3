#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-1484: the host side of deploy/deploy-compose.sh's retention step (9/8, after the gates).
# Run ON THE HOST (ssh HOST bash -s -- ARGS < this file). The VPS is shared, so this touches
# ONLY what an opentes3 deploy itself made:
#   - in BACKUP_DIR: directories named sqlite-<YYYYMMDDTHHMMSSZ> and files named
#     data-<YYYYMMDDTHHMMSSZ>.tar.gz, keeping the newest KEEP of each (never CURRENT's);
#   - image ids given as OLD_IDS (what the :prev tags pointed at before this deploy's step 1),
#     removed only when the id now has NO tag and NO container (running or stopped) uses it.
# Nothing else is listed, pruned or removed (no `docker prune`, no wildcard rm).
#
#   retention-host.sh SUDO BACKUP_DIR KEEP CURRENT_STAMP [OLD_IMAGE_ID...]
#
# Prints one "removed <what>" / "kept <what>" line per decision. Always exits 0 on a bad item:
# the caller treats this step as fail-soft.
set -u

if [ $# -lt 4 ]; then echo "usage: retention-host.sh SUDO BACKUP_DIR KEEP CURRENT_STAMP [OLD_IMAGE_ID...]" >&2; exit 2; fi
S="$1" BD="$2" KEEP="$3" CUR="$4"; shift 4
sud() { if [ "$S" = sudo ]; then sudo -n "$@"; else "$@"; fi; }
[[ "$KEEP" =~ ^[0-9]+$ ]] && [ "$KEEP" -ge 2 ] || { echo "KEEP must be an integer >= 2" >&2; exit 2; }
[[ "$CUR" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || { echo "CURRENT_STAMP must be YYYYMMDDTHHMMSSZ" >&2; exit 2; }

if sud test -d "$BD"; then
  # Stamps sort lexically = chronologically. The listing goes through sudo (dir is 700, root).
  names="$(sud ls -1 "$BD" 2>/dev/null || true)"
  for kind in sqlite data; do
    if [ "$kind" = sqlite ]; then re='^sqlite-[0-9]{8}T[0-9]{6}Z$'; else re='^data-[0-9]{8}T[0-9]{6}Z\.tar\.gz$'; fi
    list="$(printf '%s\n' "$names" | grep -E "$re" | sort -r || true)"
    n=0
    while read -r f; do
      [ -n "$f" ] || continue
      n=$((n + 1))
      if [ "$n" -le "$KEEP" ] || [[ "$f" == *"$CUR"* ]]; then continue; fi
      if [ "$kind" = sqlite ]; then sud rm -rf -- "${BD:?}/$f"; else sud rm -f -- "${BD:?}/$f"; fi \
        && echo "removed backup $f" || echo "kept backup $f (remove failed)"
    done <<<"$list"
  done
else
  echo "kept nothing to prune: $BD is not a directory"
fi

for id in "$@"; do
  [[ "$id" =~ ^(sha256:)?[0-9a-f]{12,64}$ ]] || { echo "kept image '$id' (not an image id)"; continue; }
  tags="$(docker image inspect -f '{{len .RepoTags}}' "$id" 2>/dev/null || echo gone)"
  if [ "$tags" = gone ]; then echo "kept image $id (already gone)"; continue; fi
  if [ "$tags" != 0 ]; then echo "kept image $id (still tagged)"; continue; fi
  if [ -n "$(docker ps -aq --filter "ancestor=$id" 2>/dev/null)" ]; then echo "kept image $id (a container uses it)"; continue; fi
  docker rmi "$id" >/dev/null 2>&1 && echo "removed image $id" || echo "kept image $id (rmi failed)"
done
exit 0
