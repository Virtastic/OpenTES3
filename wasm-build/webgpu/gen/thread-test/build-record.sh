#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
# Builds record.cpp with gen/gen_record.cpp and the engine's flags (link-openmw.sh) into $1. Needs emcc 6.0.1 on the PATH.
#   bash build-record.sh <out dir> && THREAD_TEST_DIR=<out dir> node run.mjs chromium record.html      (then firefox)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=$1; mkdir -p "$out"
em++ -m64 -O2 -std=c++17 -pthread -fwasm-exceptions -msimd128 --use-port=emdawnwebgpu "$here/record.cpp" "$here/../gen_record.cpp" -o "$out/record.js" \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864 -sMAXIMUM_MEMORY=17179869184 -sMALLOC=mimalloc -sEXIT_RUNTIME=0 -sENVIRONMENT=web,worker -sASSERTIONS=0
cp "$here/record.html" "$out/"
