#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
# Builds pthread.cpp with the engine's flags (link-openmw.sh) into $1. Needs emcc 6.0.1 on the PATH (an emsdk; no docker).
# HANDOVER=-sOFFSCREENCANVAS_SUPPORT=1: emscripten hands the canvas over; default: by hand (pthread.cpp, OWN_HANDOVER).
#   bash build-pthread.sh <out dir> && THREAD_TEST_DIR=<out dir> node run.mjs chromium pthread.html
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=$1; mkdir -p "$out"
em++ -m64 -O2 -std=c++20 -pthread -fwasm-exceptions -msimd128 --use-port=emdawnwebgpu "$here/pthread.cpp" -o "$out/pthread.js" \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864 -sMAXIMUM_MEMORY=17179869184 -sMALLOC=mimalloc -sEXIT_RUNTIME=0 \
  -sPTHREAD_POOL_SIZE=2 -sENVIRONMENT=web,worker -sASSERTIONS=0 ${HANDOVER:--DOWN_HANDOVER} \
  -sMAX_WEBGL_VERSION=2 -sMIN_WEBGL_VERSION=2 -sEXPORTED_RUNTIME_METHODS=wasmMemory ${EXTRA:-}
cp "$here/pthread.html" "$out/"
