#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
#
# OT3-247 (WG5): build the two pinned shader tools the WGSL bake (wgsl-bake.mjs) needs, into
# wasm-build/webgpu/.tools/bin (gitignored):
#   glslang   GLSL ES -> SPIR-V           KhronosGroup/glslang, tag $GLSLANG_TAG, built from source
#   naga      SPIR-V -> WGSL + validator  crates.io naga-cli $NAGA_VERSION, cargo install --locked
# Neither project ships a Linux binary we can pin by URL for both, so both are built from a pinned
# source version inside a pinned Rust image (no host toolchain needed, nothing installed on the
# host). It is a small build (~2 min, <2 GB): take the build lock like any bake.
#
#   flock /tmp/omw-build.lock bash wasm-build/webgpu/fetch-shader-tools.sh
#
# Then: node wasm-build/webgpu/wgsl-bake.mjs --corpus <capture.json>. To use your own builds
# instead, set GLSLANG=/path/to/glslang NAGA=/path/to/naga for the bake and skip this script.
# The default engine build never runs this.
set -euo pipefail

GLSLANG_TAG="${GLSLANG_TAG:-15.1.0}"
NAGA_VERSION="${NAGA_VERSION:-25.0.1}"
RUST_IMAGE="${RUST_IMAGE:-rust:1.86-bookworm}"
JOBS="${JOBS:-8}"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="$HERE/.tools"
mkdir -p "$OUT/bin"

if [ "${1:-}" = "--dry-run" ]; then
  echo "would build glslang $GLSLANG_TAG and naga-cli $NAGA_VERSION in $RUST_IMAGE into $OUT/bin"
  exit 0
fi

# Runs as root in the container (apt needs it); the binaries are chowned back to the caller.
docker run --rm --network=host -e HOME=/tmp/h \
  -v "$OUT:/out" "$RUST_IMAGE" bash -euo pipefail -c "
    apt-get update -qq && apt-get install -y -qq --no-install-recommends cmake python3 >/dev/null
    mkdir -p /tmp/h && cd /tmp/h
    git clone --depth 1 --branch '$GLSLANG_TAG' https://github.com/KhronosGroup/glslang.git
    cmake -S glslang -B gb -DCMAKE_BUILD_TYPE=Release -DENABLE_OPT=OFF -DENABLE_HLSL=OFF \
      -DGLSLANG_TESTS=OFF -DBUILD_SHARED_LIBS=OFF -DCMAKE_INSTALL_PREFIX=/tmp/h/gi
    cmake --build gb -j '$JOBS' --target glslang-standalone
    cp gb/StandAlone/glslang /out/bin/glslang
    cargo install naga-cli --version '$NAGA_VERSION' --locked --root /tmp/h/naga -j '$JOBS'
    cp /tmp/h/naga/bin/naga /out/bin/naga
    chown $(id -u):$(id -g) /out/bin/glslang /out/bin/naga
  "
{
  echo "glslang $GLSLANG_TAG"
  echo "naga-cli $NAGA_VERSION"
  echo "image $RUST_IMAGE"
} > "$OUT/VERSIONS"
"$OUT/bin/glslang" --version | head -1
"$OUT/bin/naga" --version 2>/dev/null || true
echo "tools in $OUT/bin"
