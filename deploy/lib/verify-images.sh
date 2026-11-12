# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
#
# OT3-322: the production image checks, shared by build-prod.sh (after its own build) and
# deploy-compose.sh (on the tags it is about to ship, before anything running is stopped).
# Sourced, not run. The caller defines run() (prints the command; runs it unless a dry run).
#
#   verify_engine_image TAG   the versioned openmw.js exports no omw_debug_* (C++ hooks compiled
#                             out, configure-openmw.sh -DOMW_TEST_HOOKS), and openmw.data carries
#                             no scripts/mp/buildflags.lua "testHooks = true" (link-openmw.sh) while
#                             still carrying player.lua's require of it (proves the grep looked at
#                             the baked Lua at all).
#   verify_peer_image TAG MODE  MODE image: /app/phase-tables holds every table
#                             tools/build-phase-tables.sh requires, non-empty. MODE host: skipped
#                             (the tables are mounted on the host).

OMW_PHASE_TABLE_FILES="phase-cells.json phase-quests.json phase-stages.json phase-refs.json phase-ref-effects.json phase-locks.json script-classes.json story-kills.json"

verify_engine_image() {
  local tag="$1"
  echo "==> verify $tag: test hooks compiled out"
  # shellcheck disable=SC2016
  run docker run --rm --entrypoint sh "$tag" -c '
    set -e
    d=/srv/e/$(cat /srv/engine-version.txt)
    [ -s "$d/openmw.js" ] && [ -s "$d/openmw.data" ] || { echo "FAIL no engine in $d"; exit 1; }
    if grep -q omw_debug_ "$d/openmw.js"; then echo "FAIL openmw.js exports omw_debug_* (TEST_HOOKS=1 build)"; exit 1; fi
    grep -q "scripts.mp.buildflags" "$d/openmw.data" || { echo "FAIL player.lua not found in openmw.data; the check cannot see the baked Lua"; exit 1; }
    if grep -q "testHooks = true" "$d/openmw.data"; then echo "FAIL openmw.data has buildflags.lua testHooks = true"; exit 1; fi
    echo "ok   no omw_debug_* exports, no testHooks flag in the baked Lua ($d)"'
}

verify_peer_image() {
  local tag="$1" mode="${2:-image}"
  if [ "$mode" = host ]; then
    echo "==> verify $tag: phase tables skipped (PHASE_TABLES=host)"
    return 0
  fi
  echo "==> verify $tag: phase tables present and non-empty"
  run docker run --rm --entrypoint sh "$tag" -c "
    set -e
    for f in $OMW_PHASE_TABLE_FILES; do
      [ -s /app/phase-tables/\$f ] || { echo \"FAIL /app/phase-tables/\$f missing or empty\"; exit 1; }
    done
    # Not just present: the two core tables must hold more than an empty {} or [].
    for f in phase-quests.json phase-cells.json; do
      [ \$(wc -c < /app/phase-tables/\$f) -gt 64 ] || { echo \"FAIL /app/phase-tables/\$f is effectively empty\"; exit 1; }
    done
    echo 'ok   phase tables: $OMW_PHASE_TABLE_FILES'"
}
