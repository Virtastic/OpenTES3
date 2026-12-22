#!/bin/bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# Finding 1321: scene_keep.cpp with the real scene, for the host.   build.sh <webgpu include dir> <out dir>
#   webgpu include: a directory with webgpu/webgpu.h (emdawnwebgpu's)
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); W=$(cd "$HERE/../.." && pwd); INC=$(cd "$1" && pwd); mkdir -p "$2/wgsl"; OUT=$(cd "$2" && pwd)
for r in "$HERE"/../osg-bench/reflect-frame/*.reflect; do
  cp "$r" "$OUT/wgsl/"; echo "// not compiled (stubbed webgpu.h)" > "$OUT/wgsl/$(basename "$r" .reflect)"
done
F="-std=c++20 -O1 -g1 -w -I$HERE/stub -I$INC -I$W"
pids=()
for f in wgpu_scene scene_logic wg_post wg_shadows wg_gui wg_readback; do g++ $F -c "$W/$f.cpp" -o "$OUT/$f.o" & pids+=($!); done
g++ $F -c "$HERE/scene_keep.cpp" -o "$OUT/scene_keep.o" & pids+=($!)
for p in "${pids[@]}"; do wait "$p"; done
# A webgpu.h call the scene has learnt since and this tool has no stub for ends the run if it is made, by its name.
rm -f "$OUT/unstubbed.o"
{ echo '#include <cstdio>'; echo '#include <cstdlib>'
  comm -23 <(nm -u "$OUT"/*.o | awk '$1=="U" && $2~/^wgpu/{print $2}' | sort -u) <(nm --defined-only "$OUT"/*.o | awk '$3~/^wgpu/{print $3}' | sort -u) \
    | sed 's/.*/extern "C" void &() { std::fprintf(stderr, "scene_keep: no stub for &\\n"); std::abort(); }/'
} > "$OUT/unstubbed.cpp"
g++ -c "$OUT/unstubbed.cpp" -o "$OUT/unstubbed.o"
g++ "$OUT"/*.o -o "$OUT/scene_keep"
