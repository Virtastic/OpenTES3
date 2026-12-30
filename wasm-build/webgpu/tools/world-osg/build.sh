#!/bin/bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-2592: gen_world_osg_test.cpp, and OT3-2602: gen_ground_osg_test.cpp, against the real OSG, compiled for the host: no docker, no emscripten, no GL.
#   build.sh <deps dir> <gles include dir> <stub include dir> <libosgn.a> <out dir>
# The first three as for ../stategraph/build.sh, which also makes libosgn.a (minutes, once). No GL call may be made:
# each one that OSG could make is a stub that aborts.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../../../.." && pwd)
DEPS=$(cd "$1" && pwd); GLES=$(cd "$2" && pwd); STUB=$(cd "$3" && pwd); LIB=$(realpath "$4"); mkdir -p "$5"; OUT=$(cd "$5" && pwd)
F="-std=c++20 -O1 -g1 -w -pthread -fsanitize=address,undefined -fno-sanitize=vptr -DOSG_LIBRARY_STATIC -DOT_LIBRARY_STATIC
  -include $ROOT/wasm-build/include/gl_compat.h -I$DEPS/wasm64/include -I$GLES -I$STUB -I$ROOT/openmw"
W=$ROOT/wasm-build/webgpu
g++ $F -c "$W/osg/gen_world_osg.cpp" -o "$OUT/a.o" & a=$!
g++ $F -c "$W/tools/world-osg/gen_world_osg_test.cpp" -o "$OUT/b.o" & b=$!
g++ $F -c "$ROOT/openmw/components/sceneutil/positionattitudetransform.cpp" -o "$OUT/c.o" & c=$!
wait $a; wait $b; wait $c
g++ $F -c "$W/osg/gen_ground_osg.cpp" -o "$OUT/d.o" & d=$!
g++ $F -c "$W/tools/world-osg/gen_ground_osg_test.cpp" -o "$OUT/e.o" & e=$!
g++ $F -c "$W/scene_logic.cpp" -o "$OUT/f.o" & f=$!
wait $d; wait $e; wait $f
link() {
  local bad=0 # both, so that the stubs below cover what either of them lacks
  g++ $F "$OUT"/[abc].o "$@" "$LIB" -ldl -lpthread -o "$OUT/gen_world_osg_test" || bad=1
  g++ $F "$OUT"/[acdef].o "$@" "$LIB" -ldl -lpthread -o "$OUT/gen_ground_osg_test" || bad=1
  return $bad
}
if ! link 2> "$OUT/link.txt"; then
  { echo '#include <cstdlib>'; echo 'extern "C" {'
    grep -o "undefined reference to .gl[A-Z][A-Za-z0-9]*'" "$OUT/link.txt" | sed "s/.*\(gl[A-Z][A-Za-z0-9]*\)'/void \1() { std::abort(); }/" | sort -u
    echo '}'; } > "$OUT/glstubs.cpp"
  link "$OUT/glstubs.cpp"
fi
"$OUT/gen_world_osg_test"
"$OUT/gen_ground_osg_test"
