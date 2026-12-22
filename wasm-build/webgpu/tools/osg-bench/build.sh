#!/bin/bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-1029: the WebGPU draw traversal as the engine runs it (OSG + the bridge + the scene), in V8.
#
#   build.sh <repo root> <out dir> [name]     then     cd <out dir> && node <name>.js [frames]
#
# Builds osg_bench.cpp (the frame) with what the OMW_WEBGPU=1 bake links for it: the real OSG of
# deps/wasm64 (libosgUtil, libosg, libOpenThreads, as the bake's), wasm-build/webgpu/osg/
# osg_wgpu_bridge.cpp with the bake's flags and the OpenMW headers (its OpenMW classes' code is never
# linked: those paths are never reached in this frame, -sERROR_ON_UNDEFINED_SYMBOLS=0), the scene
# and the quiet layer (every wasm-build/webgpu/*.cpp the bake compiles, wg_readpixels.cpp and
# omw_webgpu.cpp aside: the page's glue), and ../scene-bench/stubs.cpp (webgpu.h stubbed, every
# buffer write in a checksum). pre.js fakes the hidden WebGL2 context OSG talks to.
# openmw_typeinfo.cpp: a type_info for each OpenMW class the bridge casts to (its paths never reached).
#
# The deps (gitignored) come from the main checkout: DEPS (default <repo root>/deps) must hold
# wasm64/{lib,include}, src/bullet3 and src/boost_1_85_0; the OpenMW headers need yaml-cpp's
# (YAML_INC, else yaml-cpp 0.8.0's headers are fetched into <out dir>/yaml once).
#
# An A/B of a change: build the base and the working tree, then run them in turn on a quiet machine:
#   git worktree add --detach /tmp/base <base>   (or git archive <base> | tar -x -C /tmp/base)
#   build.sh /tmp/base <out> base && build.sh . <out> head
#   cd <out> && for i in 1 2 3; do node base.js; node head.js; done | grep 'osg-bench:'
# Extra flags: CXXX (compile) and LINKX (link, e.g. --profiling-funcs for node --cpu-prof).
set -euo pipefail
ROOT=$(cd "$1" && pwd)
mkdir -p "$2"
OUT=$(cd "$2" && pwd)
NAME=${3:-osg-bench}
HERE=$(cd "$(dirname "$0")" && pwd)
DEPS=$(cd "${DEPS:-$ROOT/deps}" && pwd)
YAML_INC=${YAML_INC:-}
if [ -z "$YAML_INC" ]; then
  YAML_INC="$OUT/yaml/yaml-cpp-0.8.0/include"
  if [ ! -f "$YAML_INC/yaml-cpp/yaml.h" ]; then
    mkdir -p "$OUT/yaml"
    curl -fsSL https://github.com/jbeder/yaml-cpp/archive/refs/tags/0.8.0.tar.gz | tar -xz -C "$OUT/yaml" yaml-cpp-0.8.0/include
  fi
fi
mkdir -p "$OUT/wgsl" "$OUT/emcache" "$OUT/reflect"
cp "$HERE"/../scene-bench/reflect/*.reflect "$OUT/reflect/"
# OT3-1029 (round 7): today's shaders (LightBuffer[32]) before and after the shared uniform blocks
# (wgsl-prep SHARED_BLOCKS), each with its pairs.txt: node <name>.js <frames> reflect-lb32|reflect-shared
# (BENCH_LIGHTS=32). An A/B of the split runs the base on reflect-lb32 and the head on reflect-shared.
# OT3-1029 (round 12): reflect-frame, reflect-shared with the frame uniforms in their own block (frame-reflect.mjs).
for set in reflect-lb32 reflect-shared reflect-frame; do mkdir -p "$OUT/$set" && cp "$HERE/$set"/* "$OUT/$set/"; done
docker run --rm --network=host -m 6g -e EM_CACHE=/c -e CXXX="${CXXX:-}" -e LINKX="${LINKX:-}" \
  -v "$OUT/emcache":/c -v "$OUT":/o -v "$ROOT":/r:ro -v "$DEPS":/deps:ro -v "$YAML_INC":/yaml:ro -v "$HERE/..":/t:ro \
  -w /o openmw-builder64:1 bash -c "
set -e
W=/r/wasm-build/webgpu
F='-O2 -m64 -pthread -fwasm-exceptions -msimd128 --use-port=emdawnwebgpu'
OSGF=\"-std=c++20 -D_LIBCPP_ENABLE_CXX17_REMOVED_FEATURES -DBT_USE_DOUBLE_PRECISION -include /r/wasm-build/include/mygui_char_traits_fix.h -include /r/wasm-build/include/gl_compat.h -I/r/openmw -I/deps/wasm64/include -I/deps/src/bullet3/src -I/deps/src/boost_1_85_0 -I/deps/wasm64/include/MYGUI -I/yaml -Wno-inconsistent-missing-override\"
rm -rf obj-$NAME && mkdir -p obj-$NAME
pids=()
for f in wgpu_scene scene_logic wg_post wg_shadows wg_gui wg_readback wg_glquiet; do em++ \$F \$CXXX -std=c++17 -c \$W/\$f.cpp -o obj-$NAME/\$f.o & pids+=(\$!); done
em++ \$F \$CXXX -std=c++17 -DOMW_BENCH_WITH_GLQUIET -DOMW_BENCH_WORD_CHECKSUM -I\$W -c /t/scene-bench/stubs.cpp -o obj-$NAME/stubs.o & pids+=(\$!)
em++ \$F \$CXXX \$OSGF -c \$W/osg/osg_wgpu_bridge.cpp -o obj-$NAME/osg_wgpu_bridge.o & pids+=(\$!)
em++ \$F \$CXXX \$OSGF -I\$W -c /t/osg-bench/osg_bench.cpp -o obj-$NAME/osg_bench.o & pids+=(\$!)
em++ \$F \$CXXX -std=c++17 -c /t/osg-bench/openmw_typeinfo.cpp -o obj-$NAME/openmw_typeinfo.o & pids+=(\$!)
for p in \${pids[@]}; do wait \$p; done
em++ -O2 \$LINKX -m64 -pthread -fwasm-exceptions -msimd128 --use-port=emdawnwebgpu -sALLOW_MEMORY_GROWTH=1 -sEXIT_RUNTIME=1 \
  -sMAX_WEBGL_VERSION=2 -sMIN_WEBGL_VERSION=2 -sFULL_ES3=1 -sMALLOC=mimalloc -sERROR_ON_UNDEFINED_SYMBOLS=0 \
  -sNODERAWFS=1 -sINITIAL_MEMORY=536870912 -Wno-pthreads-mem-growth -Wno-deprecated --pre-js /t/osg-bench/pre.js \
  obj-$NAME/*.o /deps/wasm64/lib/libosgParticle.a /deps/wasm64/lib/libosgDB.a /deps/wasm64/lib/libosgUtil.a \
  /deps/wasm64/lib/libosg.a /deps/wasm64/lib/libOpenThreads.a -o $NAME.js
chown -R $(id -u):$(id -g) /o
"
echo "built $OUT/$NAME.js: cd $OUT && node $NAME.js [frames] (reads reflect/, writes wgsl/)"
