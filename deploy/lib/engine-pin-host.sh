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
# The way back is rollback-host.sh's (it takes the newest copy with the old build's pin).
#
# Only the value of that one line changes. The file holds the gateway password and the sign-in
# secrets: nothing of it is printed, and its owner and mode must come out as they went in, or the
# step fails with the original back in place.
#
#   engine-pin-host.sh set SUDO CONFIG COPY PIN on|off   the same, and [sharing] scriptClasses (finding 2037): set together with
#                                                      the images, so that the old build never runs with it, before or after
#   engine-pin-host.sh edit PIN [on|off]               the config on stdin, as "set" would leave it, on stdout (the check
#                                                      before the deploy, on the laptop)
set -u

usage() { echo "usage: engine-pin-host.sh set SUDO CONFIG COPY PIN [on|off] | edit PIN [on|off]" >&2; exit 2; }
# One table: from its header to the next header. A key that is there changes; scriptClasses may have to be added, once.
edit() {
  awk -v pin="$1" -v sc="$2" '
    function add() { if (sc != "" && !done) { print "scriptClasses = " (sc == "on" ? "true" : "false"); done = 1 } }
    /^[[:space:]]*\[/ { t = $0; sub(/^[[:space:]]*/, "", t); sub(/[[:space:]]*(#.*)?$/, "", t); print; if (t == "[sharing]") held = 1; else held = 0; table = t; if (held && !has) add(); next }
    table == "[engine]" && /^[[:space:]]*pin[[:space:]]*=[[:space:]]*"/ { sub(/"[^"]*"/, "\"" pin "\"") }
    table == "[sharing]" && /^[[:space:]]*scriptClasses[[:space:]]*=/ { if (sc != "") { sub(/=[[:space:]]*(true|false)/, "= " (sc == "on" ? "true" : "false")); done = 1 } }
    { print }
    END { if (sc != "" && !done) { print ""; print "[sharing]"; add() } }' has="$3" -
}
has_sc() { sed -n -E '/^[[:space:]]*\[sharing\]/,/^[[:space:]]*\[/ p' | grep -Eq '^[[:space:]]*scriptClasses[[:space:]]*='; }
edited() { local has=""; if printf '%s\n' "$1" | has_sc; then has=1; fi; printf '%s\n' "$1" | edit "$PIN" "$CLASSES" "$has"; }
MODE="${1-}"
case "$MODE" in edit) [ $# -ge 2 ] || usage; PIN="$2" CLASSES="${3-}" ;; set) [ $# -ge 5 ] || usage; S="$2" CFG="$3" COPY="$4" PIN="$5" CLASSES="${6-}" ;; *) usage ;; esac
case "$CLASSES" in ''|on|off) ;; *) usage ;; esac
[[ "$PIN" =~ ^[0-9a-f]{12}$ ]] || { echo "FAIL '$PIN' is not an engine build (12 hex)" >&2; exit 2; }
if [ "$MODE" = edit ]; then edited "$(cat)"; exit; fi

sud() { if [ "$S" = sudo ]; then sudo -n "$@"; else "$@"; fi; }
own() { sud stat -c '%u:%g %a' "$1" 2>/dev/null; }
before="$(own "$CFG")"
[ -n "$before" ] && sud cp -p -- "$CFG" "$COPY" || { echo "FAIL could not copy $CFG; it is unchanged" >&2; exit 1; }
want="$(edited "$(sud cat -- "$CFG")")"
if printf '%s\n' "$want" | grep -Eq '^[[:space:]]*pin[[:space:]]*=[[:space:]]*"'"$PIN"'"' \
  && printf '%s\n' "$want" | sud tee -- "$CFG" >/dev/null && [ "$(own "$CFG")" = "$before" ] && [ "$(sud cat -- "$CFG")" = "$want" ]; then
  echo "ok   [engine] pin = $PIN${CLASSES:+, [sharing] scriptClasses $CLASSES} (before: $COPY)"
else
  sud cp -p -- "$COPY" "$CFG"
  echo "FAIL could not write the pin into $CFG; the old file is back" >&2; exit 1
fi
