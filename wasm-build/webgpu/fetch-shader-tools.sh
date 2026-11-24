#!/usr/bin/env bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-247 (WG5): fetch the two pinned shader tools the WGSL bake (wgsl-bake.mjs) needs, into
# wasm-build/webgpu/.tools/bin (gitignored):
#   glslang   GLSL ES -> SPIR-V           KhronosGroup/glslang release $GLSLANG_VERSION (Linux binary)
#   naga      SPIR-V -> WGSL + validator  crates.io naga-cli $NAGA_VERSION, built with its Cargo.lock
# Every download is checked against a sha256 pinned below before it is unpacked. naga ships no
# binary, so it is built on the host with a pinned standalone Rust toolchain (rustc + cargo +
# rust-std, also sha256-pinned) unpacked into .tools/rust; no docker, nothing installed outside
# .tools. A small host build (~2-3 min on 16 jobs, <2 GB): no build lock needed.
#
#   bash wasm-build/webgpu/fetch-shader-tools.sh            # fetch + build
#   bash wasm-build/webgpu/fetch-shader-tools.sh --dry-run  # print what it would fetch
#
# Then: node wasm-build/webgpu/wgsl-bake.mjs. To use your own builds instead, set
# GLSLANG=/path/to/glslang NAGA=/path/to/naga for the bake and skip this script.
# The default engine build never runs this.
set -euo pipefail

GLSLANG_VERSION=16.6.0
GLSLANG_SHA256=2c34071f56ecf39d16233294d3739cf43f981fd39080f2fd9dccb782101191ce
NAGA_VERSION=30.0.1
NAGA_SHA256=45283c11b8b1da1936214eefc9caf9c1bc74ae5c090023eaea84ba317a194c8c
RUST_VERSION=1.99.0
RUST_TRIPLE=x86_64-unknown-linux-gnu
declare -A RUST_SHA256=(
  [rustc]=77171ba2a0345fdf2abc4fedda55d6de078dae7a68527c28be8c77dcc9604bd5
  [cargo]=d7674918d28093097614cd9728b6ca60db9ea3038f640f0bd1e9a4188c7568ce
  [rust-std]=3e58dff2d0b72196b5ea4e90536e174d400de88564a52694686b81e091169933
)
# Khronos GLES 2/3 headers: OSG's headers include <GLES2/gl2.h>, and permutations.mjs compiles the
# engine's ShaderManager on the host (tools/shader_expand.cpp) against them. Pinned commits.
GL_REGISTRY=https://raw.githubusercontent.com/KhronosGroup/OpenGL-Registry/6b64e5ef9cdc5b5a9951d07c30f7db1bebc31b55
EGL_REGISTRY=https://raw.githubusercontent.com/KhronosGroup/EGL-Registry/db3425b8246136faccb5e2782b5694960bd6edf1
declare -A GLES_SHA256=(
  [GLES2/gl2.h]=ba5e8e1755642efeb2d0f34b4cfe261cdbf6471e7763a40c7de10dff4c3c4921
  [GLES2/gl2ext.h]=9afc725e9dda7c8b476e7337e75b22fa660ed462c169e203ec28c10e62f91f4c
  [GLES2/gl2platform.h]=f5da0747540a50be5f44aad264aae45bdf157a192c40f17487dd9a2f99c71b6c
  [GLES3/gl3.h]=a0e4880142bd059bd4d7446f257920b5020b8bbb0a86eb0149cbd1ea2fcf8cb0
  [GLES3/gl3platform.h]=a9e060dae5a2b11c5a889b679692b7089a10a7e03ebfbb6cf28217f6e322fb08
  [KHR/khrplatform.h]=7b1e01aaa7ad8f6fc34b5c7bdf79ebf5189bb09e2c4d2e79fc5d350623d11e83
)
JOBS="${JOBS:-16}"
UA="shader-tools-fetch"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="$HERE/.tools"
DL="$OUT/dl"        # downloads only (untrusted until their sha256 matches)
SRC="$OUT/src"      # unpacked archives
GLSLANG_URL="https://github.com/KhronosGroup/glslang/releases/download/$GLSLANG_VERSION/glslang-$GLSLANG_VERSION-linux-x86_64-release.tar.gz"
NAGA_URL="https://static.crates.io/crates/naga-cli/naga-cli-$NAGA_VERSION.crate"
rust_url() { echo "https://static.rust-lang.org/dist/$1-$RUST_VERSION-$RUST_TRIPLE.tar.xz"; }

if [ "${1:-}" = "--dry-run" ]; then
  echo "glslang  $GLSLANG_URL sha256 $GLSLANG_SHA256"
  echo "naga-cli $NAGA_URL sha256 $NAGA_SHA256"
  for c in rustc cargo rust-std; do echo "$c $(rust_url "$c") sha256 ${RUST_SHA256[$c]}"; done
  for h in "${!GLES_SHA256[@]}"; do echo "$h sha256 ${GLES_SHA256[$h]}"; done
  echo "into $OUT/bin and $OUT/gles/include"
  exit 0
fi
[ "$(uname -m)" = x86_64 ] && [ "$(uname -s)" = Linux ] || { echo "pinned for Linux x86_64 only; set GLSLANG=/NAGA= instead" >&2; exit 2; }

mkdir -p "$OUT/bin" "$DL" "$SRC"

# fetch URL FILE SHA256: download once, refuse (and delete) anything whose sha256 differs.
fetch() {
  local url="$1" file="$DL/$2" want="$3"
  if [ ! -f "$file" ]; then
    curl -fsSL -A "$UA" -o "$file.part" "$url"
    mv "$file.part" "$file"
  fi
  local got; got="$(sha256sum "$file" | cut -d' ' -f1)"
  if [ "$got" != "$want" ]; then
    rm -f "$file"
    echo "sha256 mismatch for $url: got $got, pinned $want" >&2
    exit 1
  fi
}

# glslang: the release binary.
fetch "$GLSLANG_URL" "glslang-$GLSLANG_VERSION.tar.gz" "$GLSLANG_SHA256"
rm -rf "$SRC/glslang" && mkdir -p "$SRC/glslang"
tar -xzf "$DL/glslang-$GLSLANG_VERSION.tar.gz" -C "$SRC/glslang"
GL_BIN="$(find "$SRC/glslang" -type f \( -name glslang -o -name glslangValidator \) -perm -u+x | head -1)"
[ -n "$GL_BIN" ] || { echo "no glslang binary in the release archive" >&2; exit 1; }
install -m 755 "$GL_BIN" "$OUT/bin/glslang"

# GLES headers (text; checked like every download, then copied into place).
for h in "${!GLES_SHA256[@]}"; do
  case "$h" in KHR/*) base="$EGL_REGISTRY/api/$h" ;; *) base="$GL_REGISTRY/api/$h" ;; esac
  fetch "$base" "$(echo "$h" | tr / _)" "${GLES_SHA256[$h]}"
  install -D -m 644 "$DL/$(echo "$h" | tr / _)" "$OUT/gles/include/$h"
done

# naga: a pinned Rust toolchain, then the pinned crate with its own Cargo.lock.
RUST="$OUT/rust-$RUST_VERSION"
if [ ! -x "$RUST/bin/cargo" ]; then
  rm -rf "$RUST" "$SRC/rust" && mkdir -p "$SRC/rust"
  for c in rustc cargo rust-std; do
    fetch "$(rust_url "$c")" "$c-$RUST_VERSION.tar.xz" "${RUST_SHA256[$c]}"
    tar -xJf "$DL/$c-$RUST_VERSION.tar.xz" -C "$SRC/rust"
    bash "$SRC/rust/$c-$RUST_VERSION-$RUST_TRIPLE/install.sh" --prefix="$RUST" --disable-ldconfig >/dev/null
  done
fi
fetch "$NAGA_URL" "naga-cli-$NAGA_VERSION.crate" "$NAGA_SHA256"
rm -rf "$SRC/naga-cli-$NAGA_VERSION"
tar -xzf "$DL/naga-cli-$NAGA_VERSION.crate" -C "$SRC"
CARGO_HOME="$OUT/cargo-home" PATH="$RUST/bin:$PATH" \
  "$RUST/bin/cargo" install --locked --path "$SRC/naga-cli-$NAGA_VERSION" --root "$OUT/naga" -j "$JOBS" --quiet
install -m 755 "$OUT/naga/bin/naga" "$OUT/bin/naga"

{
  echo "glslang $GLSLANG_VERSION $GLSLANG_SHA256"
  echo "naga-cli $NAGA_VERSION $NAGA_SHA256"
  echo "rust $RUST_VERSION"
} > "$OUT/VERSIONS"
"$OUT/bin/glslang" --version | head -1
"$OUT/bin/naga" --version 2>/dev/null || true
echo "tools in $OUT/bin"
