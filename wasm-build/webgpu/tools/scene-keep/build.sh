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
g++ "$OUT"/*.o -o "$OUT/scene_keep"
