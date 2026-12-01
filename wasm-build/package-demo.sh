#!/bin/bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-1072: the free ?nomw demo as its OWN preload package, openmw-demo.{data,js}.
#
# openmw.data used to preload the whole of fsroot/, demo included: 144 MB of the 205 MB file,
# 18.5 MB of its 33.5 MB brotli. Online players and single player on retail data never read
# /gamedata, yet every one of them downloaded it on the first visit and again after every
# release (openmw.data lives in the versioned e/<hash>/ dir). link-openmw.sh now leaves
# fsroot/gamedata* out of openmw.data and calls this script for the demo package, which only
# play/index.html?nomw loads (a <script> for openmw-demo.js before openmw.js; the loader then
# fetches openmw-demo.data through Module.locateFile).
#
# The package is emscripten's own file_packager output, the same code that preloads openmw.data:
# openmw-demo.js pushes its runWithFS onto Module.preRun (openmw.js is not loaded yet), which
# creates /gamedata and holds a run dependency until openmw-demo.data is in MEMFS. So the
# engine never starts before the demo files exist, and /gamedata is where it always was.
# (The engine exports FS_createPath, FS_createDataFile, addRunDependency and
# removeRunDependency because openmw.data is preloaded the same way; link-openmw.sh checks it.)
#
# Usage: OUT=<dir> [ROOT=<repo>] [EMSDK_BIN=<emscripten>] bash wasm-build/package-demo.sh
#   FILE_PACKAGER  the packager command (default: python3 $EMSDK_BIN/tools/file_packager.py);
#                  the tests pass a stub.
#   OMW_DEMO_REQUIRED=1  an empty fsroot/gamedata is fatal (the image builds set it, as the
#                  Dockerfile guard does); otherwise it warns and writes nothing (a local
#                  engine build without the demo: ?nomw then says the demo is not installed).
set -euo pipefail

ROOT="${ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
OUT="${OUT:?OUT=<dir> (the build dir that holds openmw.data)}"
EMSDK_BIN="${EMSDK_BIN:-/opt/homebrew/Cellar/emscripten/6.0.1/libexec}"
DEMO="$ROOT/fsroot/gamedata"
NAME=openmw-demo

if [ -z "$(ls -A "$DEMO" 2>/dev/null)" ]; then
  if [ "${OMW_DEMO_REQUIRED:-0}" = 1 ]; then
    echo "FATAL: $DEMO is missing or empty: the ?nomw demo package would be empty." >&2
    exit 1
  fi
  echo "WARN: $DEMO is missing or empty: no $NAME package; ?nomw will not boot from this build." >&2
  rm -f "$OUT/$NAME.data" "$OUT/$NAME.js"
  exit 0
fi

# Run from OUT with a bare target name: file_packager names the run dependency and
# Module.preloadResults after the target AS GIVEN, and locateFile is asked for its basename.
# --no-node: the page is the only consumer. No --use-preload-cache: the HTTP cache already keeps
# it (demo/<hash>/ is immutable, wasm-build/version-engine.sh).
read -r -a PACKAGER <<<"${FILE_PACKAGER:-python3 $EMSDK_BIN/tools/file_packager.py}"
( cd "$OUT" && "${PACKAGER[@]}" "$NAME.data" --preload "$DEMO@/gamedata" --js-output="$NAME.js" --no-node --quiet )

# The loader must name the demo files and nothing else. A packager that silently wrote an empty
# package, or one that took the whole fsroot, is a broken demo or a broken split.
[ -s "$OUT/$NAME.data" ] && [ -s "$OUT/$NAME.js" ] || { echo "FATAL: $NAME.data / $NAME.js not written in $OUT" >&2; exit 1; }
grep -q '/gamedata/' "$OUT/$NAME.js" || { echo "FATAL: $NAME.js names no /gamedata/ file" >&2; exit 1; }
if grep -qE '"/(resources|icu|openmw\.cfg)' "$OUT/$NAME.js"; then
  echo "FATAL: $NAME.js carries engine files (resources/icu/openmw.cfg): those belong in openmw.data" >&2; exit 1
fi
echo "Demo package: $(ls -la "$OUT/$NAME.data" "$OUT/$NAME.js" | awk '{print $9, $5}' | tr '\n' ' ')"
