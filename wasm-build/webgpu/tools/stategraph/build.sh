#!/bin/bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-2413: churn.cpp with the real OSG (deps/src/osg, the web build's configured headers), compiled for
# the host: no docker, no emscripten, no GL.   build.sh <deps dir> <gles include dir> <stub include dir> <out dir> [frames]
#   deps dir:    the main checkout's deps/ (src/osg, wasm64/include)
#   gles include: a directory with GLES2/, GLES3/ and KHR/ (wasm-build/webgpu/.tools/gles/include)
#   stub include: a directory with an empty emscripten.h
# The OSG objects are kept in <out dir>/obj: the first build takes minutes, later ones seconds.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../../../.." && pwd)
DEPS=$(cd "$1" && pwd); GLES=$(cd "$2" && pwd); STUB=$(cd "$3" && pwd); mkdir -p "$4/obj"; OUT=$(cd "$4" && pwd)
S=$DEPS/src/osg/src
F="-O2 -g1 -w -fPIC -pthread -fno-strict-aliasing -DOSG_LIBRARY_STATIC -DOT_LIBRARY_STATIC -include $ROOT/wasm-build/include/gl_compat.h -I$S/osgUtil/tristripper/include -I$S/osg/dxtctool -I$DEPS/wasm64/include -I$GLES -I$STUB"
export F S OUT
if [ ! -s "$OUT/libosgn.a" ]; then
  find "$S/OpenThreads/pthreads" "$S/OpenThreads/common" "$S/osg" "$S/osgUtil" -name '*.cpp' \
    | grep -v Matrix_implementation.cpp | xargs -P "${JOBS:-8}" -I{} sh -c \
      'o=$OUT/obj/$(echo {} | sed "s#$S/##;s#[/+]#_#g").o; [ -s $o ] || g++ -std=c++17 $F -x c++ -I$(dirname {}) -c {} -o $o'
  ar rcs "$OUT/libosgn.a" "$OUT"/obj/*.o
fi
link() {
  g++ -std=c++20 $F -I"$ROOT/openmw" "$ROOT/wasm-build/webgpu/tools/stategraph/churn.cpp" \
    "$ROOT/openmw/components/sceneutil/statesetupdater.cpp" "$@" "$OUT/libosgn.a" -ldl -lpthread -o "$OUT/churn"
}
# The gl* calls OSG makes when it draws: the cull makes none, so each is a stub that aborts.
link 2> "$OUT/link.txt" || true
{ echo '#include <cstdlib>'; echo 'extern "C" {'
  grep -o "undefined reference to .gl[A-Z][A-Za-z0-9]*'" "$OUT/link.txt" | sed "s/.*\(gl[A-Z][A-Za-z0-9]*\)'/void \1() { std::abort(); }/" | sort -u
  echo '}'; } > "$OUT/glstubs.cpp"
link "$OUT/glstubs.cpp"
"$OUT/churn" "${5:-200}"
