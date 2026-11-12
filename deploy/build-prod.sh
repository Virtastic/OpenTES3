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
# Verification, after the builds (deploy/lib/verify-images.sh):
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
# shellcheck source=deploy/lib/verify-images.sh
. "$REPO/deploy/lib/verify-images.sh"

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

# The checks themselves live in deploy/lib/verify-images.sh; deploy-compose.sh runs them again on
# the tags it ships.
verify_engine() { verify_engine_image "$ENGINE_TAG"; }
verify_peer() { verify_peer_image "$PEER_TAG" "$PHASE_TABLES"; }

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
