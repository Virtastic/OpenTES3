#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-964: run the mesh fix list's gtest (openmw/apps/components_tests/nif/testmeshfixes.cpp)
# and, since OT3-1015, the load-time cleanup pass's (testcleanup.cpp: cleanup.cpp)
# natively with g++, without a native OpenMW build. OT3-1070 adds the S3TC decoder's
# (tests3tcdecode.cpp: components/resource/s3tcdecode.cpp). It compiles meshfixes.cpp and the test file
# against the OSG headers of deps/wasm64 (header-only use: Vec2f/Vec3f), yaml-cpp and googletest
# at the exact archives openmw/extern/CMakeLists.txt pins (fetched once into $CACHE, checked by
# SHA-512), and stubs.cpp for the NIF record vtables.
#
#   ci/capped.sh 4 -- bash wasm-build/nif-hosttest/run.sh
#
# OMW_REPEATED_TRIS_DUMP=<file> (from `node server/tools/mesh-cost.mjs --data-dir <Data Files>
# --repeated --repeated-dump <file>`) also runs the OT3-1015 retail cross-check and prints its time.
#
# Needs g++ 13+ (std::format), curl, unzip. DEPS=<dir with include/osg> overrides deps/wasm64.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CACHE="${CACHE:-$ROOT/.hosttest}"
DEPS="${DEPS:-$ROOT/deps/wasm64}"
JOBS="${JOBS:-8}"
O="$ROOT/openmw"
[ -d "$DEPS/include/osg" ] || { echo "no OSG headers at $DEPS/include (set DEPS=)" >&2; exit 2; }

fetch() { # name url sha512
  local dir="$CACHE/$1"
  [ -d "$dir" ] && return 0
  mkdir -p "$CACHE"
  curl -fsSL -o "$CACHE/$1.zip" "$2"
  echo "$3  $CACHE/$1.zip" | sha512sum -c --quiet -
  local tmp="$CACHE/$1.unzip"
  rm -rf "$tmp" && mkdir -p "$tmp" && unzip -q "$CACHE/$1.zip" -d "$tmp"
  mv "$tmp"/* "$dir" && rm -rf "$tmp" "$CACHE/$1.zip"
}
fetch yaml https://github.com/jbeder/yaml-cpp/archive/c2680200486572baf8221ba052ef50b58ecd816e.zip \
  9eb328e37ff547e7f681d64e3a8f268a8a5645cb1c258106d1d9f959eec498dfc7c466690c56f210ad7d5fb95b806a30c87ccbb019cccf5c3c6135cfc3c13fe1
fetch gt https://github.com/google/googletest/archive/refs/tags/v1.17.0.zip \
  2712d6f6e7f38eb0c8d5ebba957588c70aff68ea433c7aa0b31bde8cacfbe47de908a6e5a99a021969da568f5075daa2c45fca602bbf56711d146d333b76562b

OBJ="$CACHE/obj"
mkdir -p "$OBJ/libs"
CXX="${CXX:-g++} -std=c++20 -O1"
# The two libraries build once; the code under test every run.
if [ ! -f "$OBJ/libs/.done" ]; then
  ls "$CACHE"/yaml/src/*.cpp | xargs -P "$JOBS" -I{} sh -c \
    "$CXX -c -I'$CACHE/yaml/include' -I'$CACHE/yaml/src' '{}' -o '$OBJ/libs/'\$(basename '{}' .cpp).o"
  $CXX -c -I"$CACHE/gt/googletest/include" -I"$CACHE/gt/googletest" \
    "$CACHE/gt/googletest/src/gtest-all.cc" -o "$OBJ/libs/gtest-all.o"
  $CXX -c -I"$CACHE/gt/googletest/include" "$CACHE/gt/googletest/src/gtest_main.cc" -o "$OBJ/libs/gtest_main.o"
  touch "$OBJ/libs/.done"
fi
INC=(-I"$O" -I"$O/extern" -I"$O/apps/components_tests" -I"$DEPS/include" -I"$CACHE/yaml/include"
  -I"$CACHE/gt/googletest/include")
$CXX -Wall -Wextra -c "${INC[@]}" "$O/components/nif/meshfixes.cpp" -o "$OBJ/meshfixes.o"
$CXX -c "${INC[@]}" -DOPENMW_MESHFIXES_YAML="\"$O/files/data/meshfixes/meshfixes.yaml\"" \
  "$O/apps/components_tests/nif/testmeshfixes.cpp" -o "$OBJ/testmeshfixes.o"
$CXX -Wall -Wextra -c "${INC[@]}" "$O/components/nif/cleanup.cpp" -o "$OBJ/cleanup.o"
# OT3-1131: the node-collapse test checks collision transforms bit for bit against osg::Matrixf's
# own multiplication, so it links OSG's matrix sources (deps/src/osg, from wasm-build/fetch-deps.sh)
# when they are there. GLES2/gl2.h is stubbed (osg/GL includes it; nothing here calls GL).
OSGSRC="${OSGSRC:-$DEPS/../src/osg/src/osg}"
OSGOBJ=()
OSGDEF=()
if [ -f "$OSGSRC/Matrixf.cpp" ]; then
  for f in Matrixf Matrixd Quat; do
    $CXX -c -I"$ROOT/wasm-build/nif-hosttest/glstub" -I"$DEPS/include" "$OSGSRC/$f.cpp" -o "$OBJ/osg-$f.o"
    OSGOBJ+=("$OBJ/osg-$f.o")
  done
  $CXX -c -I"$ROOT/wasm-build/nif-hosttest/glstub" -I"$DEPS/include" "$ROOT/wasm-build/nif-hosttest/osgstubs.cpp" -o "$OBJ/osgstubs.o"
  OSGOBJ+=("$OBJ/osgstubs.o")
  OSGDEF=(-DOPENMW_HOSTTEST_OSG_MATRIX=1)
else
  echo "nif-hosttest: no OSG sources at $OSGSRC (set OSGSRC=): the bit-identical collision test is left out" >&2
fi
$CXX -c "${INC[@]}" "${OSGDEF[@]}" -I"$ROOT/wasm-build/nif-hosttest/glstub" "$O/apps/components_tests/nif/testcleanup.cpp" -o "$OBJ/testcleanup.o"
$CXX -c "${INC[@]}" "$ROOT/wasm-build/nif-hosttest/stubs.cpp" -o "$OBJ/stubs.o"
# OT3-1070: the S3TC decoder ImageManager uses to give mip-less compressed textures a chain.
$CXX -Wall -Wextra -c "${INC[@]}" "$O/components/resource/s3tcdecode.cpp" -o "$OBJ/s3tcdecode.o"
$CXX -c "${INC[@]}" "$O/apps/components_tests/resource/tests3tcdecode.cpp" -o "$OBJ/tests3tcdecode.o"
${CXX%% *} -o "$OBJ/meshfixes-test" "$OBJ/meshfixes.o" "$OBJ/testmeshfixes.o" "$OBJ/cleanup.o" "$OBJ/testcleanup.o" \
  "$OBJ/s3tcdecode.o" "$OBJ/tests3tcdecode.o" "$OBJ/stubs.o" "${OSGOBJ[@]}" "$OBJ"/libs/*.o -lpthread
"$OBJ/meshfixes-test" "$@"
