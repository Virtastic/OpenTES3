#!/bin/bash
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
# Canonical OpenMW->WASM link step.
#
# CMake/ninja can compile everything (`ninja -C build-wasm64 components openmw-lib` +
# `ninja -C build-wasm64 apps/openmw/CMakeFiles/openmw.dir/main.cpp.o`), but the final link
# needs runtime flags (preload FS, pthread pool, WebGL2, IDBFS...) that break CMake's
# configure-time checks, so it is done out-of-band by this script.
#
# Usage:
#   ROOT=/path/to/CS-Web ./wasm-build/link-openmw.sh
# Produces build-wasm64/openmw.{js,wasm,data} (the engine) and openmw-demo.{js,data} (the free
# ?nomw demo, OT3-1072: package-demo.sh); deploy with:
#   cp build-wasm64/openmw.{js,wasm,data} build-wasm64/openmw-demo.{js,data} play/
#
# GOTCHAS (learned the hard way):
# - main.cpp.o is passed directly on the link line and is NOT rebuilt by
#   `ninja components openmw-lib` — build it explicitly (done below).
# - Killing this link mid-run leaves a MISMATCHED openmw.js/openmw.wasm pair; always
#   check both mtimes match before deploying.
# - Whole stack is -fwasm-exceptions (LEGACY wasm EH). Do NOT add -flto (wasm-ld
#   crashes / miscompiles boot) and do NOT set -sWASM_LEGACY_EXCEPTIONS=0.
# - ICU must be the -mt sysroot variants; hand-built deps must be compiled -pthread.

set -euo pipefail

ROOT="${ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
# Emscripten runs on python3 from PATH and REQUIRES >= 3.10. macOS ships /usr/bin/python3 at
# 3.9, and on a fresh login shell that can sit ahead of Homebrew's — at which point emcc dies
# inside CMake's configure step with a traceback about sys.version_info, which reads like a
# broken build rather than a broken PATH. Put Homebrew first so the build cannot inherit it.
export PATH="/opt/homebrew/bin:$PATH"
if ! python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)'; then
  echo "emscripten needs python3 >= 3.10; PATH resolves to $(python3 --version 2>&1) at $(command -v python3)" >&2
  exit 1
fi

EMSDK_BIN="${EMSDK_BIN:-/opt/homebrew/Cellar/emscripten/6.0.1/libexec}"

# --- WASM64 (MEMORY64) IS THE ONLY TARGET ------------------------------------------------------
# See configure-openmw.sh: wasm32 cannot hold a Tamriel Rebuilt load order and the client is
# built for MEMORY64, so the 32-bit link is gone rather than optional. EVERY archive on the link
# line below has to agree on the pointer model, and wasm-ld refuses the link outright if one
# does not ("wasm32 object file cannot be linked in wasm64 mode") -- the GOOD failure mode,
# unlike a stale archive, which links cleanly and ships a broken engine (see the ninja note
# further down).
WASM_ARCH=wasm64; ARCH_FLAG=-m64; LIB="$ROOT/deps/wasm64/lib"
SYSROOT="$EMSDK_BIN/cache/sysroot/lib/$WASM_ARCH-emscripten"
# Must match configure-openmw.sh, which configures into build-wasm64 for the same reason: a
# tree cannot hold two pointer models without ninja handing stale objects to the link.
BUILD_DIR="${OMW_BUILD_DIR:-build-wasm64}"

# Heap ceiling. wasm32 cannot exceed 4 GiB -- that is the address space, not a policy. wasm64
# can, and lifting it is the entire point of the conversion.
#
# WHY THERE IS A NUMBER HERE AT ALL, since a cap can only ever hurt: it is not optional. The
# engine builds -pthread, so its memory is shared, and the spec requires a shared memory to
# declare a maximum -- omitting it is a hard error:
#   WebAssembly.Memory(): If shared is true, maximum property should be defined.
#
# So the only question is what number, and the answer is "as high as the runtime allows", not a
# guess. V8 caps wasm64 memory at 16 GiB and rejects anything above it:
#   Property 'maximum': value 278528 is above the upper bound      (17 GiB)
# Declaring the maximum costs nothing at runtime -- it is a virtual reservation, growth stays
# lazy, and a 16 GiB maximum with a 1-page initial creates instantly. A machine without the RAM
# still fails at its own physical limit, which play/index.html:3373 already reports properly;
# a lower cap here would just make it fail EARLIER, on an invented boundary.
#
# This was 8 GiB for one build. That was an arbitrary number of mine and it could only cost
# headroom, so it is now the real ceiling.
MAX_MEMORY="${OMW_MAX_MEMORY:-17179869184}"  # 16 GiB -- V8's hard maximum for wasm64

# See configure-openmw.sh: under -pthread the GL port is libGL-mt-getprocaddr.a, and only the
# variant actually built exists in a freshly-populated wasm64 sysroot.
LIBGL_A="$SYSROOT/libGL-getprocaddr.a"
[ -f "$LIBGL_A" ] || LIBGL_A="$SYSROOT/libGL-mt-getprocaddr.a"

# GAME AUDIO GUARD. build-deps.sh:141 enables the mp3/vorbis/pcm decoders, but deps/wasm is
# GITIGNORED -- so a checkout can have the right source and a libavcodec.a built before that
# line existed. That is exactly what happened: the engine linked fine, booted fine, and every
# sound failed with 'Failed to load audio ... Failed to open input' because
# avcodec_find_decoder() returned null. FFmpegDecoder is the ONLY decoder OpenMW has, so this is
# total silence, not degraded audio, and nothing in the build noticed for months.
#
# Cheap to check, so check: the symbol is either in the archive or it is not.
if [ -f "$LIB/libavcodec.a" ] && ! grep -q ff_mp3_decoder "$LIB/libavcodec.a" 2>/dev/null; then
  echo "!! $LIB/libavcodec.a has no mp3 decoder -- THE GAME WILL BE SILENT." >&2
  echo "   Staged deps predate build-deps.sh's --enable-decoder line. Rebuild just ffmpeg:" >&2
  echo "     bash wasm-build/build-deps.sh ffmpeg" >&2
  echo "   Verify with: grep -c ff_mp3_decoder $LIB/libavcodec.a" >&2
  echo "   Continuing -- a silent build is still a build, but you have been told." >&2
fi
# Arch-aware, like LIB above: build-osg.sh stages the GENERATED osg/Config and osg/Version
# headers next to the libs, and those describe the build they came from. Pulling wasm32 headers
# into a wasm64 link would be a silent mismatch rather than a link error.
INC="${LIB%/lib}/include"
# Force-included into every translation unit. These are build INPUTS, so they live in the
# repo — they used to exist only in the maintainer's gitignored deps/wasm/include, which meant
# a clean checkout could not compile a single file ("gl_compat.h file not found"). A deps/
# copy still wins if one is present, so an existing maintainer tree is untouched.
OMW_FORCE_INC="$ROOT/wasm-build/include"
[ -f "$INC/gl_compat.h" ] && OMW_FORCE_INC="$INC"
BUILD="$ROOT/$BUILD_DIR"

cd "$BUILD"

# The multiplayer Lua package is authored in openmw/files/data but packed from the fsroot
# preload mirror (untracked since OT3-242) — sync it here so the two can never drift (the rest of resources/vfs is a
# deliberately-divergent manual mirror; mp/ is exact by construction).
#
# cp, not rsync: the release image (Dockerfile) has no rsync, so this line exited 127 and took
# the whole v1.1.0 release build with it after a 13-minute compile. The Jenkins builder happens
# to have rsync installed, so the dev path stayed green and only the PUBLIC release broke.
# Removing the dependency is smaller than installing a package into the image for one directory
# copy. `rm -rf` then `cp -a` is exactly `rsync -a --delete` for this case: mirror the source,
# drop anything stale in the destination.
MP_SRC="$ROOT/openmw/files/data/scripts/mp"
MP_DST="$ROOT/fsroot/resources/vfs/scripts/mp"
rm -rf "$MP_DST"
mkdir -p "$MP_DST"
cp -a "$MP_SRC/." "$MP_DST/"
# OT3-6: the page-command test hooks (give:, setlevel, quest: ...) answer only in a bake that
# asks for them. The harness builds (Jenkins build-engine.sh, local full-stack) pass
# OMW_TEST_HOOKS=1; release and prod leave it unset, and player.lua then drops every command
# the page itself does not send.
# OT3-234: and without the flag the handlers themselves are blanked out (strip-testhooks.awk),
# so a release openmw.data carries no give/kill/quest seam at all, gated or not.
if [ "${OMW_TEST_HOOKS:-0}" = 1 ]; then
  echo 'return { testHooks = true }' > "$MP_DST/buildflags.lua"
else
  for f in "$MP_DST"/*.lua; do
    awk -f "$ROOT/wasm-build/strip-testhooks.awk" "$f" > "$f.strip" && mv "$f.strip" "$f" || exit 1
  done
fi
cp "$ROOT/openmw/files/data/mp.omwscripts" "$ROOT/fsroot/resources/vfs/mp.omwscripts"
# OT3-1887: it starts scripts/mp/viewdist.lua in both modes; from a stale mirror neither would have it.
cp "$ROOT/openmw/files/data/builtin.omwscripts" "$ROOT/fsroot/resources/vfs/builtin.omwscripts"
# vfs-mw's copy is that list plus the game's lines (openmw/files/data-mw/CMakeLists.txt) and hides the one above.
awk -v base="$ROOT/openmw/files/data/builtin.omwscripts" \
  '$0 == "@BUILTIN_SCRIPTS@" { while ((getline line < base) > 0) print line; print ""; next } { print }' \
  "$ROOT/openmw/files/data-mw/builtin.omwscripts.in" > "$ROOT/fsroot/resources/vfs-mw/builtin.omwscripts"
# OT3-505 follow-up (2026-11-16): the MyGUI layouts are authored in openmw/files/data/mygui and
# read by C++ (getWidget by name), so they must ship with the code that reads them. They were part
# of the hand-kept mirror, and OT3-505's new DifficultyBox never reached a bake: every client
# died at boot with "widget name 'DifficultyBox' ... not found", which failed the whole sweep. Copy
# them on every link, and refuse to link if any repo layout still differs from what gets packed.
MYGUI_SRC="$ROOT/openmw/files/data/mygui"
MYGUI_DST="$ROOT/fsroot/resources/vfs/mygui"
mkdir -p "$MYGUI_DST"
cp -a "$MYGUI_SRC/." "$MYGUI_DST/"
for f in "$MYGUI_SRC"/*; do
  cmp -s "$f" "$MYGUI_DST/$(basename "$f")" || { echo "FATAL: mygui layout not synced: $(basename "$f")" >&2; exit 1; }
done
# OT3-214: the mesh hand-fix list, read by the engine from the VFS at meshfixes/meshfixes.yaml.
mkdir -p "$ROOT/fsroot/resources/vfs/meshfixes"
cp "$ROOT/openmw/files/data/meshfixes/meshfixes.yaml" "$ROOT/fsroot/resources/vfs/meshfixes/meshfixes.yaml"
# OT3-1181: the material classes (PBR-lite, wetness, the generated normal maps), at materials/materials.yaml.
mkdir -p "$ROOT/fsroot/resources/vfs/materials"
cp "$ROOT/openmw/files/data/materials/materials.yaml" "$ROOT/fsroot/resources/vfs/materials/materials.yaml"
cp "$ROOT/openmw/files/data/materials/materials-old.yaml" "$ROOT/fsroot/resources/vfs/materials/materials-old.yaml" # ?relief=old
# OT3-1245: which textures are windows and which houses are empty, at windows/windowglow.yaml (?windowlight=1).
mkdir -p "$ROOT/fsroot/resources/vfs/windows"
cp "$ROOT/openmw/files/data/windows/windowglow.yaml" "$ROOT/fsroot/resources/vfs/windows/windowglow.yaml"

# fsroot/defaults.bin is the engine's built-in default settings: the base64 of
# openmw/files/settings-default.cfg, exactly what CMake's pack_resource_file writes for a native
# build. It is preloaded from fsroot/ and NOTHING else regenerated it, so it went stale the moment
# a setting was added (OT3-210's [Models] mesh cleanup): an engine baked from the new source then
# died at startup with "Trying to retrieve a non-existing setting". Regenerate it on every link.
cmake -DINPUT_FILE="$ROOT/openmw/files/settings-default.cfg" -DOUTPUT_FILE="$ROOT/fsroot/defaults.bin" \
  -P "$ROOT/openmw/cmake/base64.cmake" || exit 1

# ICU DATA. The emscripten ICU port links `libicu_stubdata` — ICU's "data supplied elsewhere"
# placeholder — and ships the actual package under ports/icu without linking it. Nothing was
# supplying it, so ICU had NO locale data: NumberFormat::createInstance returned null and
# MessageFormat::format called a virtual on it, which is a bare `RuntimeError: null function`
# in wasm. The engine died in SettingsWindow's constructor on every single boot.
#
# main.cpp points ICU here with u_setDataDirectory("/icu") under __EMSCRIPTEN__; this stages the
# package it reads. Copied from the emsdk cache rather than committed: it is ~28 MB of upstream
# build output, and it belongs in the same category as the rest of deps/.
# Three places it can come from, in order. The emsdk cache is only populated where the ICU
# port has actually been built, and the prebaked builder image (openmw-builder64:1) does NOT
# carry it -- the data is staged into the source tree instead, which is the convention
# ci/jenkins/build-engine.sh asserts on and ci/jenkins/restage-inputs.sh restages from
# ~/build-artifacts. Looking only in the cache made this script fail every build on the
# build server while passing on a laptop with a warm emsdk -- so accept a pre-staged copy
# and fall back to the cache, rather than the other way round.
ICU_TARGET="$ROOT/fsroot/icu/icudt68l.dat"
ICU_STAGED="$ROOT/fsroot/icudt68l.dat"
ICU_DAT="${EMSDK_BIN}/cache/ports/icu/icu/source/data/in/icudt68l.dat"
# The full package ships. Trimming it (28.6 MB of a 32 MB openmw.data) needs the data rebuilt with
# ICU_DATA_FILTER_FILE: filtering the built .dat leaves the locale index pointing at removed
# entries and the engine dies with `null function` (bisected; the filter script was removed in
# OT3-240).
trim_icu() { cp "$1" "$2"; }   # trim_icu <src> <dst>

if [ -s "$ICU_TARGET" ]; then
  echo "   ICU data already staged at fsroot/icu/icudt68l.dat"
elif [ -s "$ICU_STAGED" ]; then
  mkdir -p "$ROOT/fsroot/icu"
  trim_icu "$ICU_STAGED" "$ICU_TARGET"
  echo "   ICU data staged from fsroot/icudt68l.dat"
elif [ -f "$ICU_DAT" ]; then
  mkdir -p "$ROOT/fsroot/icu"
  trim_icu "$ICU_DAT" "$ICU_TARGET"
  echo "   ICU data staged from the emsdk ports cache"
else
  echo "!! ICU data package not found. Looked in:" >&2
  echo "     $ICU_TARGET" >&2
  echo "     $ICU_STAGED" >&2
  echo "     $ICU_DAT" >&2
  echo "   The engine will link, boot, and then die with 'null function' in SettingsWindow." >&2
  exit 1
fi

# Make sure the objects on the explicit link line are fresh.
#
# openmw-lib AND components must be built here, not just main.cpp.o. The link line below
# names libopenmw-lib.a and libcomponents.a directly, so a stale archive links CLEANLY and
# silently ships an engine without your change in it. That is not hypothetical: a new
# openmw.mp Lua binding was added to luabindings.cpp (in openmw-lib), only main.cpp.o was
# rebuilt, and the deployed client threw "attempt to call a nil value" at runtime — which
# killed the whole MP transport, because a throwing Lua handler disables its subsystem.
# Ninja no-ops these in seconds when nothing changed, so there is no reason to skip them.
ninja components openmw-lib
ninja apps/openmw/CMakeFiles/openmw.dir/main.cpp.o

# OT3-1502 (AU1): the Web Audio listener update walks only the playing sources, once a frame
# (wasm-build/js/omw_al_glue.js patches emscripten's $AL and replaces the no-op alcProcessContext).
# OMW_AL_GLUE=0 links emscripten's stock OpenAL glue; ?alglue=0 does the same at run time.
AL_GLUE_LINK=()
if [ "${OMW_AL_GLUE:-1}" = 1 ]; then
  AL_GLUE_LINK=(--js-library "$ROOT/wasm-build/js/omw_al_glue.js")
fi

# X11 no-op stubs (osgViewer's X11 backend symbols; see wasm-build/x11_stubs.c).
"$EMSDK_BIN/emcc" $ARCH_FLAG -O2 -pthread -fwasm-exceptions -msimd128 -c "$ROOT/wasm-build/x11_stubs.c" -o "$BUILD/x11_stubs.o"

# OT3-245 (WG3): OMW_WEBGPU=1 bakes a DUAL-renderer engine: everything below plus emdawnwebgpu
# (Dawn's webgpu.h for the browser, --use-port=emdawnwebgpu; the deprecated -sUSE_WEBGPU is not
# used) and the WG4 device bring-up in wasm-build/webgpu/omw_webgpu.cpp. It still draws with
# WebGL2 by default; play/index.html starts WebGPU only when the page chose it (?renderer=webgpu,
# OT3-255). Unset or 0 (every normal bake): WEBGPU_LINK is empty and the link line, and so the
# engine, are byte-for-byte what they were. specialHTMLTargets is exported so the page can point
# SDL's '#canvas' at the hidden GL canvas while WebGPU owns #canvas; the list repeats the default
# EXPORTED_RUNTIME_METHODS below (a later -s wins), keep the two in step.
WEBGPU_LINK=()
if [ "${OMW_WEBGPU:-0}" = 1 ]; then
  # Every wasm-build/webgpu/*.cpp: omw_webgpu.cpp (WG4 bring-up) and the wg_*.cpp helpers (WG9
  # shadows, WG10 post, WG11 GUI/maps, WG12 readback). Their tests (webgpu/test/) are host-only.
  echo "==> OMW_WEBGPU=1: linking emdawnwebgpu + wasm-build/webgpu/*.cpp (dual renderer, WebGL2 default)"
  WEBGPU_OBJS=()
  shopt -s nullglob # OT3-2587: gen/ has headers only until its first .cpp comes
  for src in "$ROOT"/wasm-build/webgpu/*.cpp "$ROOT"/wasm-build/webgpu/gen/*.cpp; do
    obj="$BUILD/$(basename "${src%.cpp}").o"
    # A test build's "out of memory" answer (?rtoomtest=, s1999) is in this one file. Not for all of them: wgpu_scene.cpp
    # would time every draw and log each second, and a measurement would no longer be of what players get.
    hooks=""
    if [ "${OMW_TEST_HOOKS:-0}" = 1 ] && [ "$(basename "$src")" = wg_rtguard.cpp ]; then hooks="-DOMW_TEST_HOOKS"; fi
    "$EMSDK_BIN/em++" $ARCH_FLAG -O2 -pthread -fwasm-exceptions -msimd128 --use-port=emdawnwebgpu -std=c++17 $hooks \
      -c "$src" -o "$obj"
    WEBGPU_OBJS+=("$obj")
  done
  # WG6 (OT3-248): the OSG recording bridge needs the OSG and OpenMW headers and C++20 (the
  # engine's standard), so it is compiled with the main.cpp flags, apart from the loop above.
  # WG10 (OT3-252) reads the PostProcessor/PingPongCanvas headers: components/fx pulls in
  # settings/shadermanager.hpp (yaml-cpp, fetched by openmw/extern into the build tree) and
  # settings.hpp (MyGUI_Colour.h).
  # OT3-2587: and the new path's OSG side (osg/gen_*.cpp), which reads the same headers.
  for src in "$ROOT"/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp "$ROOT"/wasm-build/webgpu/osg/gen_*.cpp; do
    obj="$BUILD/$(basename "${src%.cpp}").o"
    "$EMSDK_BIN/em++" $ARCH_FLAG -O2 -pthread -fwasm-exceptions -msimd128 --use-port=emdawnwebgpu -std=c++20 \
      -D_LIBCPP_ENABLE_CXX17_REMOVED_FEATURES -DBT_USE_DOUBLE_PRECISION \
      -include "$OMW_FORCE_INC/mygui_char_traits_fix.h" -include "$OMW_FORCE_INC/gl_compat.h" \
      -I"$ROOT/openmw" -I"$INC" -I"$ROOT/deps/src/bullet3/src" -I"$ROOT/deps/src/boost_1_85_0" \
      -I"$INC/MYGUI" -I"$BUILD/extern/fetched/yaml-cpp/include" -I"$BUILD/_deps/yaml-cpp-src/include" \
      -c "$src" -o "$obj"
    WEBGPU_OBJS+=("$obj")
  done
  shopt -u nullglob
  # UA1 (OT3-1510) step 2: fast_uniforms.cpp (the one explicit instantiation behind appliedListOf, used
  # by the bridge and the WebGL2 leaf) and osg_gl_fastleaf.cpp (the WebGL2 render leaf; its
  # omw_gl_fastleaf_start is EMSCRIPTEN_KEEPALIVE, like omw_webgpu_start). OSG headers only, C++20.
  for src in fast_uniforms osg_gl_fastleaf; do
    "$EMSDK_BIN/em++" $ARCH_FLAG -O2 -pthread -fwasm-exceptions -msimd128 -std=c++20 \
      -include "$OMW_FORCE_INC/gl_compat.h" -I"$INC" \
      -c "$ROOT/wasm-build/webgpu/osg/$src.cpp" -o "$BUILD/$src.o"
    WEBGPU_OBJS+=("$BUILD/$src.o")
  done
  # WGSL modules (the WG5 bake output, packed in wgsl/pack + hand-written templates/), with their .reflect
  # sidecars, ride in this bake's openmw.data at /resources/shaders/wgsl. The default bake
  # preloads only fsroot/, so its openmw.data is unchanged.
  # OT3-1865: wgsl/out is the same modules one file each, 49 MB in the page's memory; it stays out. An output without
  # its pack, or beside the pack of another bake, stops the build: it would ship no shaders, or old ones.
  if [ -d "$ROOT/wasm-build/webgpu/wgsl/out" ] && ! { [ -s "$ROOT/wasm-build/webgpu/wgsl/pack/modules.pack" ] &&
      cmp -s "$ROOT/wasm-build/webgpu/wgsl/out/content.hash" "$ROOT/wasm-build/webgpu/wgsl/pack/content.hash"; }; then
    echo "FATAL: wasm-build/webgpu/wgsl/pack is not the pack of wgsl/out: run the shader bake again (docs/WEBGPU.md, WG5)" >&2
    exit 1
  fi
  WGSL_PRELOAD=()
  for d in pack templates; do
    if [ -d "$ROOT/wasm-build/webgpu/wgsl/$d" ]; then
      dst=/resources/shaders/wgsl; [ "$d" = templates ] && dst=/resources/shaders/wgsl/templates
      WGSL_PRELOAD+=(--preload-file "$ROOT/wasm-build/webgpu/wgsl/$d@$dst")
    else
      echo "==> OMW_WEBGPU=1: no wasm-build/webgpu/wgsl/$d: the scene will log '[gpu] wgsl miss' and draw nothing for those shaders"
    fi
  done
  WEBGPU_LINK=(--use-port=emdawnwebgpu "${WEBGPU_OBJS[@]}" ${WGSL_PRELOAD[@]+"${WGSL_PRELOAD[@]}"}
    "-sEXPORTED_RUNTIME_METHODS=['FS','ENV','callMain','Browser','ccall','stringToNewUTF8','UTF8ToString','wasmMemory','specialHTMLTargets']")
fi

# OT3-1506 (GG1, GG2): five GL glue functions replaced (no getParameter after each VAO bind, one
# heap view per uniform array). OMW_GL_GLUE=0 links emscripten's stock glue; ?glglue=0 does the same
# at run time and ?glglue=check compares the tracked index buffer with the browser's.
GL_GLUE_LINK=()
if [ "${OMW_GL_GLUE:-1}" = 1 ]; then
  GL_GLUE_LINK=(--js-library "$ROOT/wasm-build/js/omw_gl_glue.js")
fi

"$EMSDK_BIN/em++" \
  -D_LIBCPP_ENABLE_CXX17_REMOVED_FEATURES -DBT_USE_DOUBLE_PRECISION \
  `# -msimd128 must match configure-openmw.sh: every hand-built dep already carries it, and` \
  `# main.cpp.o is compiled HERE rather than by cmake, so it would otherwise be the odd one out.` \
  $ARCH_FLAG -fwasm-exceptions -msimd128 \
  -include "$OMW_FORCE_INC/mygui_char_traits_fix.h" -include "$OMW_FORCE_INC/gl_compat.h" \
  -Wno-missing-template-arg-list-after-template-kw -Wno-error=missing-template-arg-list-after-template-kw \
  -pthread \
  -I"$ROOT/deps/src/bullet3/src" -I"$INC" -I"$ROOT/deps/src/boost_1_85_0" \
  -O3 -DNDEBUG \
  -lopenal \
  ${AL_GLUE_LINK[@]+"${AL_GLUE_LINK[@]}"} \
  --use-port=sdl2 --use-port=freetype --use-port=harfbuzz --use-port=libpng \
  --use-port=libjpeg --use-port=zlib --use-port=ogg --use-port=vorbis \
  -sALLOW_MEMORY_GROWTH=1 -sMAX_WEBGL_VERSION=2 -sMIN_WEBGL_VERSION=2 -sFULL_ES3=1 \
  -sEXIT_RUNTIME=0 -sPTHREAD_POOL_SIZE=9 -sINITIAL_MEMORY=536870912 \
  `# OT3-1820: INITIAL_MEMORY is only the SMALLEST start. play/index.html (STARTMEM) makes the memory: 1.5` \
  `# GiB as before, 512 MiB on a small machine or when 1.5 GiB is refused. Its smallest size must` \
  `# equal this, and its maximum not pass MAX_MEMORY, or the wasm does not instantiate (startmemorypage.test.ts).` \
  `# MAXIMUM_MEMORY defaults to 2GB (emsdk src/settings.js:211), so ALLOW_MEMORY_GROWTH over a` \
  `# 1.5GB initial had only ~512MB of headroom -- the shadow map alone was ~1GB before it was` \
  `# halved. wasm32 addresses 4GB, which the wasm32 build takes in full -- and that is the` \
  `# whole reason the wasm64 build exists: 4GB is the ENTIRE 32-bit address space, so there` \
  `# was no headroom left to give a Tamriel Rebuilt load order.` \
  `#` \
  `# The wasm64 ceiling is MAX_MEMORY above: 16 GiB, V8's hard maximum (an earlier comment here` \
  `# said 8GB; that was the first step and is no longer true). Growth is lazy, so the ceiling` \
  `# costs nothing until used; play/index.html still tiers the engine by navigator.deviceMemory.` \
  `# What a tier really uses is the telemetry usedMb (sbrk(0), OT3-1547), not heapMb.` \
  "-sMAXIMUM_MEMORY=$MAX_MEMORY" \
  -sASSERTIONS=0 -sMALLOC=mimalloc \
  -sENVIRONMENT=web,worker \
  ${OMW_PROFILING:+--profiling-funcs} \
  `# openmw.js.symbols: function index -> name. A browser crash names wasm-function[N] only` \
  `# (prod 2026-10-15: memory access out of bounds, unresolvable). Does not touch the wasm.` \
  --emit-symbol-map \
  ${OMW_CLOSURE:+--closure=1} \
  -Wl,--whole-archive \
    "$LIB/libosgdb_bmp.a" "$LIB/libosgdb_dds.a" "$LIB/libosgdb_freetype.a" \
    "$LIB/libosgdb_jpeg.a" "$LIB/libosgdb_osg.a" "$LIB/libosgdb_png.a" \
    "$LIB/libosgdb_serializers_osg.a" "$LIB/libosgdb_tga.a" \
  -Wl,--no-whole-archive \
  apps/openmw/CMakeFiles/openmw.dir/main.cpp.o \
  -o openmw.js \
  apps/openmw/libopenmw-lib.a \
  extern/osg-ffmpeg-videoplayer/libosg-ffmpeg-videoplayer.a \
  "$LIB/libavcodec.a" "$LIB/libavformat.a" "$LIB/libavutil.a" \
  "$LIB/libswscale.a" "$LIB/libswresample.a" \
  extern/oics/liboics.a extern/oics/liblocal_tinyxml.a \
  components/libcomponents.a \
  "$LIB/libosgParticle.a" "$LIB/libosgViewer.a" "$LIB/libosgShadow.a" \
  "$LIB/libboost_program_options.a" \
  "$LIB/libosgAnimation.a" "$LIB/libosgGA.a" "$LIB/libosgText.a" \
  "$LIB/libosgDB.a" "$LIB/libosgUtil.a" "$LIB/libosgSim.a" "$LIB/libosg.a" \
  "$LIB/libOpenThreads.a" "$LIB/libboost_iostreams.a" \
  "$LIBGL_A" \
  "$LIB/libMyGUIEngineStatic.a" "$LIB/liblua.a" "$LIB/libopenal_stub.a" "$LIB/liblz4.a" \
  _deps/recastnavigation-build/DebugUtils/libDebugUtils.a \
  _deps/recastnavigation-build/DetourTileCache/libDetourTileCache.a \
  _deps/recastnavigation-build/Detour/libDetour.a \
  _deps/recastnavigation-build/Recast/libRecast.a \
  extern/libsqlite3.a extern/smhasher/libsmhasher.a \
  "$SYSROOT/libicu_common-mt.a" "$SYSROOT/libicu_i18n-mt.a" "$SYSROOT/libicu_stubdata-mt.a" \
  _deps/yaml-cpp-build/libyaml-cpp.a \
  "$LIB/libBulletCollision.a" "$LIB/libLinearMath.a" \
  "$BUILD/x11_stubs.o" \
  -sERROR_ON_UNDEFINED_SYMBOLS=0 \
  -lidbfs.js -lwebsocket.js -sFORCE_FILESYSTEM=1 \
  `# ccall: play/index.html calls omw_set_clipboard, which takes a POINTER. Under MEMORY64 a` \
  `# raw export takes an i64 and a JS Number throws 'Cannot convert .. to a BigInt', so that` \
  `# call goes through ccall, which marshals the string. Proven by the memory64 gate (removed, OT3-240).` \
  `# wasmMemory: the only way to read the live heap size (wasmMemory.buffer.byteLength). The` \
  `# device tiering in play/index.html sizes itself against the heap, and on wasm64 the` \
  `# ceiling is no longer a constant that can be assumed -- so it has to be observable.` \
  -sEXPORTED_RUNTIME_METHODS=['FS','ENV','callMain','Browser','ccall','stringToNewUTF8','UTF8ToString','wasmMemory'] \
  -sEXPORTED_FUNCTIONS=['_main','_malloc','_free','_sbrk'] \
  ${WEBGPU_LINK[@]+"${WEBGPU_LINK[@]}"} \
  ${GL_GLUE_LINK[@]+"${GL_GLUE_LINK[@]}"} \
  `# OT3-1072: openmw.data is the ENGINE's files only (resources, client Lua, shaders, fonts,` \
  `# ICU, openmw.cfg). The free ?nomw demo (fsroot/gamedata, 144 MB) is its own package,` \
  `# openmw-demo.{data,js} (package-demo.sh below), which only index.html?nomw loads: online` \
  `# play and retail single player never read /gamedata. The glob also keeps any` \
  `# fsroot/gamedata.<something> copy (gamedata.old-retail-DONOTSHIP) out of the public file.` \
  `# OT3-1094: fsroot/icudt68l.dat is the STAGING copy of the ICU data (see above); the engine` \
  `# reads fsroot/icu/icudt68l.dat only (main.cpp u_setDataDirectory("/icu")). Preloading both` \
  `# shipped 28.5 MB twice, ~7 MB brotli each (too far apart for brotli to share).` \
  --preload-file "$ROOT/fsroot@/" --exclude-file "$ROOT/fsroot/gamedata*" --exclude-file "$ROOT/fsroot/icudt68l.dat"

# The split, checked on what was built: openmw.js carries the preload manifest, so a /gamedata
# entry in it means the demo went back into openmw.data. And the demo package's loader calls
# these four on Module; emscripten exports them because openmw.data is preloaded the same way.
if grep -q '/gamedata' openmw.js; then
  echo "FATAL: openmw.js names /gamedata: the ?nomw demo is inside openmw.data again (OT3-1072)" >&2; exit 1
fi
# OT3-1502: the AU1 patch is in openmw.js (an emsdk bump or a dropped --js-library would bring back
# the three full source walks a frame without failing anything else).
if [ "${OMW_AL_GLUE:-1}" = 1 ]; then
  grep -q 'omwPlaying' openmw.js || { echo "FATAL: openmw.js has no omwPlaying: wasm-build/js/omw_al_glue.js was not linked (OT3-1502)" >&2; exit 1; }
fi
# OT3-1094: one ICU data file, where the engine reads it.
grep -q '"/icu/icudt68l\.dat"' openmw.js || { echo "FATAL: openmw.data has no /icu/icudt68l.dat: the engine dies in SettingsWindow with 'null function'" >&2; exit 1; }
if grep -q '"/icudt68l\.dat"' openmw.js; then
  echo "FATAL: openmw.data carries the staging copy /icudt68l.dat too (28.5 MB the engine never reads, OT3-1094)" >&2; exit 1
fi
# OT3-1506: the GG1 override really replaced the stock glBindVertexArray (an emsdk bump or a
# silently dropped --js-library would bring back its getParameter(34965) after every bind).
if [ "${OMW_GL_GLUE:-1}" = 1 ]; then
  grep -q 'omwIbo0' openmw.js || { echo "FATAL: openmw.js has no omwIbo0: wasm-build/js/omw_gl_glue.js was not linked (OT3-1506)" >&2; exit 1; }
  if grep -q 'bindVertexArray(GL.vaos\[vao\]);var ibo=GLctx.getParameter(34965)' openmw.js; then
    echo "FATAL: openmw.js still has the stock glBindVertexArray: the OT3-1506 override did not win" >&2; exit 1
  fi
fi
for fn in FS_createPath FS_createDataFile addRunDependency removeRunDependency; do
  grep -qE "Module\[[\"']$fn[\"']\] ?=" openmw.js || { echo "FATAL: openmw.js does not export Module[\"$fn\"]; openmw-demo.js cannot load" >&2; exit 1; }
done
OUT="$BUILD" ROOT="$ROOT" EMSDK_BIN="$EMSDK_BIN" bash "$ROOT/wasm-build/package-demo.sh"

echo "Linked: $(ls -la openmw.js openmw.wasm openmw.data | awk '{print $9, $5}')"
echo "Deploy: cp $BUILD_DIR/openmw.{js,wasm,data} $BUILD_DIR/openmw-demo.{js,data} play/"
