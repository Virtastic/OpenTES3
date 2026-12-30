#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-278: build the two PRODUCTION images locally and verify them without running the game.
#
#   deploy/build-prod.sh [--dry-run] [--only engine|peer]
#
# Environment:
#   ENGINE_TAG    engine/static image tag      (default opentes3:prod)
#   PEER_TAG      gateway+peer image tag       (default opentes3-mp:prod)
#                 OT3-544: the defaults are the names the play.opentes3.com compose files run,
#                 so deploy-compose.sh ships them as built. (They were openmw-web:prod /
#                 openmw-mp:prod, v1's repository names; a deploy under those overwrote v1's
#                 openmw-mp:prev rollback image on the shared host.)
#   MWDATA_DIR    retail "Data Files" dir, the peer's build context for the phase tables
#                 (required unless PHASE_TABLES=host)
#   PHASE_TABLES  "image" (default: generated in the build from MWDATA_DIR) or "host" (the tables
#                 are mounted on the host and OMW_PHASE_TABLES points at them; the image has none)
#   OMW_WEBGPU    1 (default since OT3-2124: WebGPU is every browser's default renderer) bakes the
#                 shaders and builds the engine with WebGPU and WebGL2; 0 = WebGL2 only, on purpose
#   MIN_FREE_GB   refuse to start below this much available memory (default 10)
#   ALLOW_DIRTY   1 builds from a tree with uncommitted changes to tracked files; refused otherwise,
#                 because then no commit says what runs live (a dry run only warns)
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
#   peer:   /app/phase-tables holds every table tools/build-tables.sh writes (phase tables,
#           content-table.json with its sections, tables-stamp.json at the schema this server reads), non-empty
#           (skipped with PHASE_TABLES=host).
set -euo pipefail

DRY=0
ONLY=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --only) ONLY="${2:?--only engine|peer}"; shift ;;
    -h|--help) sed -n '5,/^set -euo pipefail/p' "$0" | sed '$d'; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

REPO="$(cd "$(dirname "$0")/.." && pwd)"
ENGINE_TAG="${ENGINE_TAG:-opentes3:prod}"
PEER_TAG="${PEER_TAG:-opentes3-mp:prod}"
PHASE_TABLES="${PHASE_TABLES:-image}"
# OT3-2124: exported, so verify-images.sh judges the engine by the same answer.
export OMW_WEBGPU="${OMW_WEBGPU:-1}"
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

dirty="$(git -C "$REPO" status --porcelain --untracked-files=no 2>/dev/null || true)"
if [ -n "$dirty" ]; then
  echo "build-prod: uncommitted changes in $REPO:" >&2; printf '%s\n' "$dirty" | head -n 10 >&2
  [ "$DRY" = 1 ] || [ "${ALLOW_DIRTY:-0}" = 1 ] || die "no commit would describe this build; commit them or build from a clean worktree (ALLOW_DIRTY=1 insists)"
fi

check_memory() {
  local avail
  avail="$(free -g | awk '/^Mem:/ { print $7 }')"
  echo "build-prod: ${avail} GB available (need ${MIN_FREE_GB})"
  [ "${avail:-0}" -ge "$MIN_FREE_GB" ] || die "less than ${MIN_FREE_GB} GB available; wait for other builds/test suites to finish"
}

# The commit, on both images (finding 2036): deploy-compose.sh refuses a pair of two commits. The peer's tables stamp too.
BID="$(git -C "$REPO" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)${dirty:+-dirty}"
# OT3-3656: no answer from git is also no "uncommitted changes" above, and two images of "unknown" would pass as one release.
[ "$DRY" = 1 ] || [ "${BID%-dirty}" != unknown ] || die "git does not say which commit $REPO is: no commit would describe this build"

build_engine() {
  check_memory
  # OT3-1500: wasm-build/webgpu/wgsl/out is gitignored and the image cannot bake it (.dockerignore
  # drops the bake tools), so a WebGPU engine ships whatever the host last baked. Rebake from HEAD.
  if [ "$OMW_WEBGPU" = 1 ]; then
    run bash "$REPO/wasm-build/webgpu/fetch-shader-tools.sh"
    run node "$REPO/wasm-build/webgpu/permutations.mjs"
    run node "$REPO/wasm-build/webgpu/wgsl-bake.mjs"
    # OT3-2589: the shader copies of the new WebGPU path, from the same bake. Only a page opened with ?wgen=1 fetches the
    # file, and without it that page draws as every other: a failure here warns and never stops a release.
    run node "$REPO/wasm-build/webgpu/gen/gen-wgsl.mjs" --pack "$REPO/play/gen-wgsl.txt" \
      || echo "WARN: no shader copies for ?wgen=1 (gen-wgsl.mjs failed, see above)"
    # Finding 830: how much of the recorded pipeline list (play/gpu-pipelines.txt) is in this bake. A list that is
    # empty or of other shaders warns: players prepare less, nothing breaks. Only a damaged file stops the build.
    run node "$REPO/wasm-build/webgpu/pipeline-list.mjs" check
  fi
  run env DOCKER_BUILDKIT=1 docker build --network=host --build-arg CCACHE=1 --build-arg "OMW_WEBGPU=$OMW_WEBGPU" \
    --build-arg TEST_HOOKS=0 --label "opentes3.commit=$BID" -t "$ENGINE_TAG" -f "$REPO/Dockerfile" "$REPO"
}

build_peer() {
  check_memory
  local ctx=()
  [ "$PHASE_TABLES" = image ] && ctx=(--build-context "mwdata=$MWDATA_DIR")
  # OT3-278 (tables): the stamp names the commit the tables were generated by.
  run env DOCKER_BUILDKIT=1 docker build --network=host --build-arg CCACHE=1 --build-arg "OMW_WEBGPU=$OMW_WEBGPU" \
    --build-arg BUILD_JOBS=2 ${APT_MIRROR:+--build-arg APT_MIRROR=$APT_MIRROR} --build-arg "TABLES_BUILD_ID=$BID" "${ctx[@]}" -f "$REPO/server/Dockerfile.simpeer" --target tier2 \
    --label "opentes3.commit=$BID" -t "$PEER_TAG" "$REPO"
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
