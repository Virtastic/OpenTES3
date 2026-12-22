#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-2126: the host side of deploy/deploy-compose.sh --set-pin. Run ON THE HOST
# (ssh HOST bash -s -- ARGS < this file), only while the peer project is stopped: the server reads
# config.toml once, at boot.
#
#   engine-pin-host.sh set     SUDO CONFIG COPY PIN    copy CONFIG to COPY (owner, mode kept), then
#                                                      write PIN into the pin line of [engine]
#   engine-pin-host.sh restore SUDO CONFIG COPY        put COPY back as CONFIG (a rollback)
#
# Only the value of that one line changes. The file holds the gateway password and the sign-in
# secrets: nothing of it is printed, and its owner and mode must come out as they went in, or the
# step fails with the original back in place.
set -u

[ $# -ge 4 ] || { echo "usage: engine-pin-host.sh set|restore SUDO CONFIG COPY [PIN]" >&2; exit 2; }
MODE="$1" S="$2" CFG="$3" COPY="$4" PIN="${5-}"
sud() { if [ "$S" = sudo ]; then sudo -n "$@"; else "$@"; fi; }
own() { sud stat -c '%u:%g %a' "$1" 2>/dev/null; }

case "$MODE" in
  restore)
    sud cp -p -- "$COPY" "$CFG" || { echo "FAIL could not put $COPY back as $CFG" >&2; exit 1; }
    echo "ok   $CFG is as it was before this deploy (its engine pin too)" ;;
  set)
    [[ "$PIN" =~ ^[0-9a-f]{12}$ ]] || { echo "FAIL '$PIN' is not an engine build (12 hex)" >&2; exit 2; }
    before="$(own "$CFG")"
    [ -n "$before" ] && sud cp -p -- "$CFG" "$COPY" || { echo "FAIL could not copy $CFG; it is unchanged" >&2; exit 1; }
    # The range is the [engine] table: from its header to the next header.
    if sud sed -E -i '/^[[:space:]]*\[engine\]/,/^[[:space:]]*\[/ s/^([[:space:]]*pin[[:space:]]*=[[:space:]]*)"[^"]*"/\1"'"$PIN"'"/' "$CFG" \
      && [ "$(own "$CFG")" = "$before" ] \
      && sud sed -n -E '/^[[:space:]]*\[engine\]/,/^[[:space:]]*\[/ p' "$CFG" | grep -Eq '^[[:space:]]*pin[[:space:]]*=[[:space:]]*"'"$PIN"'"'; then
      echo "ok   [engine] pin = $PIN (before: $COPY)"
    else
      sud cp -p -- "$COPY" "$CFG"
      echo "FAIL could not write the pin into $CFG; the old file is back" >&2; exit 1
    fi ;;
  *) echo "usage: engine-pin-host.sh set|restore SUDO CONFIG COPY [PIN]" >&2; exit 2 ;;
esac
