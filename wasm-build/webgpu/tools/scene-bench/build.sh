#!/bin/bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-1023: the WebGPU scene's per-draw CPU, measured in V8 without a browser or a bake.
#
#   build.sh <webgpu dir> <out dir> [name]     then     node <out dir>/<name>.js [frames]
#
# Compiles <webgpu dir>/{wgpu_scene,scene_logic,wg_post,wg_shadows,wg_gui,wg_readback}.cpp as the
# OMW_WEBGPU=1 bake does (em++ -O2, wasm64, pthreads, wasm exceptions, simd128, emdawnwebgpu's
# webgpu.h), against stubs.cpp (every wgpu* call returns a fake handle at once) and scene_bench.cpp
# (a Balmora-like frame: 1477 draws over 5 programs whose reflections are the real WG5 bake's,
# reflect/, with a DrawInputs modelled on the bridge's StateInputs). It prints Scene::draw's time a
# draw, the asks of the bridge included, as the perf line's drawMs counts it.
#
# An A/B of a change: build the base and the working tree, then run them in turn on a quiet machine:
#   git archive <base> wasm-build/webgpu | tar -x -C /tmp/base
#   build.sh /tmp/base/wasm-build/webgpu <out> base && build.sh wasm-build/webgpu <out> head
#   for i in 1 2 3; do node <out>/base.js; node <out>/head.js; done | grep 'us a draw'
# Extra flags: CXXX (compile, e.g. -fno-inline) and LINKX (link, e.g. --profiling-funcs for
# node --cpu-prof). It runs the builder image once, no image is built or tagged.
# OT3-1025: every buffer write is folded into a checksum printed at exit ("writeBuffer checksum"):
# two scenes that must write the same uniform bytes print the same number for the same frame. The
# bench builds against scenes before value tokens too (OMW_WGPU_UNIFORM_TOKENS), so one bench A/Bs
# them. The frame: BENCH_LIGHT_RUN=n (runs of n draws one light list) and BENCH_ORIENTATIONS=n (each
# draw's orientation from n) make neighbouring draws alike; =8 and =1 bind ~79% of the fragment blocks
# again, about what the real balmora-street frame does (the default: none, OT3-1023's frame).
set -euo pipefail
SRC=$(cd "$1" && pwd)
mkdir -p "$2"
OUT=$(cd "$2" && pwd)
NAME=${3:-scene-bench}
HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$OUT/wgsl" "$OUT/emcache"
for r in "$HERE"/reflect/*.reflect; do
  cp "$r" "$OUT/wgsl/"
  base=$(basename "$r" .reflect)
  [ -f "$OUT/wgsl/$base" ] || echo "// scene-bench: the module's code is not compiled (stubbed webgpu.h)" > "$OUT/wgsl/$base"
done
docker run --rm --network=host -m 6g -e EM_CACHE=/c -e CXXX="${CXXX:-}" -e LINKX="${LINKX:-}" \
  -v "$OUT/emcache":/c -v "$OUT":/o -v "$SRC":/s:ro -v "$HERE":/h:ro -w /o openmw-builder64:1 bash -c "
set -e
F='-O2 -sMEMORY64=1 -pthread -fwasm-exceptions -msimd128 --use-port=emdawnwebgpu -std=c++17 -I/s'
mkdir -p obj-$NAME
for f in wgpu_scene scene_logic wg_post wg_shadows wg_gui wg_readback; do em++ \$F \$CXXX -c /s/\$f.cpp -o obj-$NAME/\$f.o & done
em++ \$F -c /h/stubs.cpp -o obj-$NAME/stubs.o &
em++ \$F -c /h/scene_bench.cpp -o obj-$NAME/scene_bench.o &
wait
em++ -O2 \$LINKX -sMEMORY64=1 -pthread -fwasm-exceptions -msimd128 -sALLOW_MEMORY_GROWTH=1 -sEXIT_RUNTIME=1 \
  -sNODERAWFS=1 -sINITIAL_MEMORY=268435456 -Wno-pthreads-mem-growth -Wno-deprecated --pre-js /h/pre.js obj-$NAME/*.o -o $NAME.js
chown -R $(id -u):$(id -g) /o
"
echo "built $OUT/$NAME.js: run it from $OUT (node $NAME.js [frames])"
