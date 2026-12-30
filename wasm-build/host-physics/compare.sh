#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
# compare.sh <base replay> <new replay> <Data Files>: both builds walk the same five places, crowded and
# very crowded; every position of every body in every frame must be the same to the last bit.
set -uo pipefail
BASE=$1 NEW=$2 DATA=$3
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
rc=0
run() { "$ROOT/ci/capped.sh" 6 -- setarch -R "$1" "$DATA" "$ROOT/openmw/files/settings-default.cfg" "${@:2}"; }
for scene in ${SCENES:-balmora vivec seydaneen ghostgate rooms}; do
  # Rooms are kept apart on the sim peer only; a base from before replay.cpp set this itself needs it from here.
  [ "$scene" = rooms ] && export OPENMW_MP_URL=replay OPENMW_MP_SYSTEM=1
  for crowd in "20 20 2400" "20 60 900"; do
    # shellcheck disable=SC2086
    run "$BASE" $scene $crowd "$TMP/a" 8 > "$TMP/a.txt" && run "$NEW" $scene $crowd "$TMP/b" 8 > "$TMP/b.txt" || rc=1
    echo "$scene $crowd: $("$NEW" compare "$TMP/a" "$TMP/b")" || rc=1
    cmp -s "$TMP/a" "$TMP/b" || rc=1
    grep -ho 'ms/frame step [0-9.]*\|covered.*' "$TMP/a.txt" "$TMP/b.txt" | sort -u | sed 's/^/    /'
  done
done
exit $rc
