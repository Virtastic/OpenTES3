#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
#
# OT3-278: build the two PRODUCTION images locally and verify them without running the game.
#
#   deploy/build-prod.sh [--dry-run] [--only engine|peer]
#
# Environment:
#   ENGINE_TAG    engine/static image tag      (default openmw-web:prod)
#   PEER_TAG      gateway+peer image tag       (default openmw-mp:prod)
#   MWDATA_DIR    retail "Data Files" dir, the peer's build context for the phase tables
#                 (required unless PHASE_TABLES=host)
#   PHASE_TABLES  "image" (default: generated in the build from MWDATA_DIR) or "host" (the tables
#                 are mounted on the host and OMW_PHASE_TABLES points at them; the image has none)
#   MIN_FREE_GB   refuse to start below this much available memory (default 10)
#   LOCK          build lock shared with every other build on this machine (/tmp/omw-build.lock)
#
# Rules (CLAUDE.md "Building on a shared machine"): one build at a time under the lock, a memory
# check first, BUILD_JOBS=2 for the peer, TEST_HOOKS=0 for the engine (never 1 in production).
#
# Verification, after the builds:
#   engine: the versioned openmw.js exports no omw_debug_* (C++ hooks compiled out,
#           configure-openmw.sh -DOMW_TEST_HOOKS), and openmw.data carries no
#           scripts/mp/buildflags.lua ("testHooks = true", link-openmw.sh) while still carrying
#           player.lua's require of it (proves the grep looked at the baked Lua at all).
#   peer:   /app/phase-tables holds every table tools/build-phase-tables.sh requires, non-empty
#           (skipped with PHASE_TABLES=host).
set -euo pipefail

DRY=0
ONLY=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --only) ONLY="${2:?--only engine|peer}"; shift ;;
    -h|--help) sed -n '5,30p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

REPO="$(cd "$(dirname "$0")/.." && pwd)"
ENGINE_TAG="${ENGINE_TAG:-openmw-web:prod}"
PEER_TAG="${PEER_TAG:-openmw-mp:prod}"
PHASE_TABLES="${PHASE_TABLES:-image}"
MIN_FREE_GB="${MIN_FREE_GB:-10}"
LOCK="${LOCK:-/tmp/omw-build.lock}"
TABLES="phase-cells.json phase-quests.json phase-stages.json phase-refs.json phase-ref-effects.json phase-locks.json script-classes.json story-kills.json"

run() {
  echo "+ $*"
  [ "$DRY" = 1 ] || "$@"
}

die() { echo "build-prod: $*" >&2; exit 1; }

[ "$ONLY" = engine ] || case "$PHASE_TABLES" in
  image)
    [ -n "${MWDATA_DIR:-}" ] || die "MWDATA_DIR is unset: the peer needs the game data to generate its phase tables (or set PHASE_TABLES=host explicitly)"
    [ "$DRY" = 1 ] || [ -d "$MWDATA_DIR" ] || die "MWDATA_DIR=$MWDATA_DIR is not a directory"
    ;;
  host) echo "build-prod: PHASE_TABLES=host: the peer image gets NO tables; mount them and set OMW_PHASE_TABLES on the host" ;;
  *) die "PHASE_TABLES must be image or host" ;;
esac

check_memory() {
  local avail
  avail="$(free -g | awk '/^Mem:/ { print $7 }')"
  echo "build-prod: ${avail} GB available (need ${MIN_FREE_GB})"
  [ "${avail:-0}" -ge "$MIN_FREE_GB" ] || die "less than ${MIN_FREE_GB} GB available; wait for other builds/test suites to finish"
}

build_engine() {
  check_memory
  run env DOCKER_BUILDKIT=1 docker build --network=host --build-arg CCACHE=1 \
    --build-arg TEST_HOOKS=0 -t "$ENGINE_TAG" -f "$REPO/Dockerfile" "$REPO"
}

build_peer() {
  check_memory
  local ctx=()
  [ "$PHASE_TABLES" = image ] && ctx=(--build-context "mwdata=$MWDATA_DIR")
  run env DOCKER_BUILDKIT=1 docker build --network=host --build-arg CCACHE=1 \
    --build-arg BUILD_JOBS=2 "${ctx[@]}" -f "$REPO/server/Dockerfile.simpeer" --target tier2 \
    -t "$PEER_TAG" "$REPO"
}

verify_engine() {
  echo "==> verify $ENGINE_TAG: test hooks compiled out"
  # shellcheck disable=SC2016
  run docker run --rm --entrypoint sh "$ENGINE_TAG" -c '
    set -e
    d=/srv/e/$(cat /srv/engine-version.txt)
    [ -s "$d/openmw.js" ] && [ -s "$d/openmw.data" ] || { echo "FAIL no engine in $d"; exit 1; }
    if grep -q omw_debug_ "$d/openmw.js"; then echo "FAIL openmw.js exports omw_debug_* (TEST_HOOKS=1 build)"; exit 1; fi
    grep -q "scripts.mp.buildflags" "$d/openmw.data" || { echo "FAIL player.lua not found in openmw.data; the check cannot see the baked Lua"; exit 1; }
    if grep -q "testHooks = true" "$d/openmw.data"; then echo "FAIL openmw.data has buildflags.lua testHooks = true"; exit 1; fi
    echo "ok   no omw_debug_* exports, no testHooks flag in the baked Lua ($d)"'
}

verify_peer() {
  if [ "$PHASE_TABLES" = host ]; then
    echo "==> verify $PEER_TAG: phase tables skipped (PHASE_TABLES=host)"
    return 0
  fi
  echo "==> verify $PEER_TAG: phase tables present and non-empty"
  run docker run --rm --entrypoint sh "$PEER_TAG" -c "
    set -e
    for f in $TABLES; do
      [ -s /app/phase-tables/\$f ] || { echo \"FAIL /app/phase-tables/\$f missing or empty\"; exit 1; }
    done
    # Not just present: the two core tables must hold more than an empty {} or [].
    for f in phase-quests.json phase-cells.json; do
      [ \$(wc -c < /app/phase-tables/\$f) -gt 64 ] || { echo \"FAIL /app/phase-tables/\$f is effectively empty\"; exit 1; }
    done
    echo 'ok   phase tables: $TABLES'"
}

# One lock for the whole run, taken BEFORE the memory check, so both builds run back to back
# and nothing else on the machine builds in between or alongside.
echo "+ flock $LOCK (held for the whole run)"
if [ "$DRY" != 1 ]; then
  exec 9>"$LOCK"
  flock 9
fi

if [ -z "$ONLY" ] || [ "$ONLY" = engine ]; then build_engine; verify_engine; fi
if [ -z "$ONLY" ] || [ "$ONLY" = peer ]; then build_peer; verify_peer; fi
echo "build-prod: done (engine $ENGINE_TAG, peer $PEER_TAG)"
