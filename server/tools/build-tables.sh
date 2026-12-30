#!/bin/sh
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
#
# OT3-278 (tables): THE one entry point that builds a complete table set from one content list:
#   build-tables.sh <Data Files dir> <out dir> [--content-list <file>] [--encoding win1252]
#                   [--build-id <id>]
# writes, into <out dir>:
#   the phase tables (scan-quests.mjs: phase-*.json, script-classes.json, story-kills.json)
#   content-table.json (gen-content-table.mjs: items, spells, races, classes, ...)
#   door-links.json (door-links.mjs: which cell each load door leads to, travel destinations)
#   cell-water.json (cell-water.mjs: interior water levels and door landings, OT3-534)
#   weather-regions.json (weather-regions.mjs: regions, their weather chances, the region of each exterior and each interior with a sky, OT3-582, finding 721)
#   content-list.txt (the resolved list every generator read, absolute paths, load order)
#   tables-stamp.json (tables-stamp.mjs: schema, content names/sizes/sha256, encoding, tool, time)
# Every generator reads the SAME resolved list, so the tables of one set always agree.
#
# Without --content-list: the retail masters in <Data Files dir> (Morrowind, Tribunal, Bloodmoon,
# engine order); any other plugin lying there is ignored. A modded world passes the list the
# server derives from its own mod configuration (the dashboard's "Regenerate tables" does).
# No .esm in the data dir (a build without data) -> writes nothing and succeeds.
# Content present -> every step must succeed, or this exits non-zero and fails the build.
# --encoding mirrors the engine's encoding= setting; --build-id (or OMW_TABLES_BUILD_ID) names
# the tool build in the stamp (build-prod.sh passes the git commit).
set -eu
DATA="$1"
OUT="$2"
shift 2
LIST=""
ENC="win1252"
BUILD_ID="${OMW_TABLES_BUILD_ID:-unknown}"
while [ $# -gt 0 ]; do
  case "$1" in
    --content-list) LIST="$2"; shift 2 ;;
    --encoding) ENC="$2"; shift 2 ;;
    --build-id) BUILD_ID="$2"; shift 2 ;;
    *) echo "build-tables: unknown option $1" >&2; exit 2 ;;
  esac
done
# The content list holds absolute paths (it is read again from <out dir>, so a relative data dir
# would resolve against the wrong directory): make <Data Files dir> absolute when it exists.
[ -d "$DATA" ] && DATA="$(cd "$DATA" && pwd)"
T="$(cd "$(dirname "$0")" && pwd)" # absolute: the node -e import() below reads a relative path as a package name
mkdir -p "$OUT"
if [ -z "$LIST" ] && { [ ! -d "$DATA" ] || ! find "$DATA" -maxdepth 1 -type f -iname '*.esm' | grep -q .; }; then
  echo "tables: no .esm in $DATA, skipping (provide one with --build-context mwdata=<Data Files>)"
  exit 0
fi
# Resolve the list once; every generator below reads this file.
if [ -n "$LIST" ]; then
  node -e 'import("'"$T"'/content-args.mjs").then((m) => console.log(m.readContentList(process.argv[1], process.argv[2]).join("\n")))' "$LIST" "$DATA" > "$OUT/content-list.txt"
else
  node -e 'import("'"$T"'/content-args.mjs").then((m) => console.log(m.defaultContentList(process.argv[1]).join("\n")))' "$DATA" > "$OUT/content-list.txt"
fi
grep -qi 'morrowind\.esm$' "$OUT/content-list.txt" || { echo "tables: Morrowind.esm is not in the content list" >&2; exit 1; }
echo "tables: content list ($ENC):"; sed 's/^/  /' "$OUT/content-list.txt"
L="$OUT/content-list.txt"
node "$T/scan-quests.mjs" --out-dir "$OUT" --content-list "$L" --encoding "$ENC"
rm -f "$OUT/content-table.json"
node "$T/gen-content-table.mjs" --out "$OUT/content-table.json" --content-list "$L" --encoding "$ENC"
# OT3-388: the door link table (optional for the server; a failure here must still fail the build).
node "$T/door-links.mjs" --out "$OUT/door-links.json" --content-list "$L" --encoding "$ENC"
# OT3-534: interior water levels, so a respawn point is never under water (optional for the server).
node "$T/cell-water.mjs" --out "$OUT/cell-water.json" --content-list "$L" --encoding "$ENC"
# OT3-582: weather regions, so a declared region is checked against the content (optional for the server).
node "$T/weather-regions.mjs" --out "$OUT/weather-regions.json" --content-list "$L" --encoding "$ENC"
for f in phase-cells.json phase-quests.json phase-stages.json phase-refs.json phase-ref-effects.json phase-locks.json script-classes.json story-kills.json phase-load-order.json content-table.json door-links.json cell-water.json evidence-chests.json stash-chests.json weather-regions.json actor-homes.json organic-loot.json menu-locals.json client-local-refs.json stat-raise-refs.json dialogue-sales.json kept-clicks.json dear-refs.json story-talk.json story-parts.json story-mouths.json; do
  [ -s "$OUT/$f" ] || { echo "tables: $f missing after the build" >&2; exit 1; }
done
node "$T/tables-stamp.mjs" --out "$OUT" --build-id "$BUILD_ID" --content-list "$L" --encoding "$ENC"
