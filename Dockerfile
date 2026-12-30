# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
# syntax=docker/dockerfile:1
# =============================================================================================
# Engine web image for OpenTES3 (v2).
#  - builder stage: incremental OpenTES3 build (fast, FROM the prebaked openmw-builder image).
#  - runtime stage: caddy:alpine serving the web root with the app's serving contract.
# Built by ci/jenkins/build-engine.sh for the harness; the v2 deploy path is not settled yet.
# =============================================================================================

# ---- builder ---------------------------------------------------------------------------------
# openmw-builder64:1 (Dockerfile.builder64), and no ARG to choose anything else: wasm64/MEMORY64
# is the only target. A wasm32 engine cannot hold a Tamriel Rebuilt load order, and the client
# is built for MEMORY64, so offering the choice only offered a way to build the wrong thing —
# which is exactly what the v1.2.0 release did the first time it was cut. The builder image
# sets ENV OMW_WASM64=1, which nothing reads any more (OT3-240).
FROM openmw-builder64:1 AS builder
# ROOT + EM_LIBEXEC drive configure-openmw.sh; EMSDK_BIN drives link-openmw.sh (emcc/em++ + sysroot).
ENV ROOT=/build EM_LIBEXEC=/emsdk/upstream/emscripten EMSDK_BIN=/emsdk/upstream/emscripten
WORKDIR /build

# OPT-IN COMPILE CACHE (CCACHE=1; ci/jenkins/build-engine.sh passes it, nothing else does). A
# Lua edit or a new scenario changes this stage's COPY inputs and used to recompile all ~890
# C++ objects (~9 min) that had not changed. ccache keys each object on its PREPROCESSED source
# plus the full command line -- content, never mtimes -- so it cannot hand back a stale object,
# which is the failure the "no build-wasm cache mount" note below is about. Default 0: the prod
# and release builds stay the clean compile they have always been.
ARG CCACHE=0
# OT3-6/OT3-13: 1 bakes the harness test hooks in (configure-openmw.sh, link-openmw.sh). Dev bakes only; release
# and prod leave it 0.
ARG TEST_HOOKS=0
RUN if [ "$CCACHE" = 1 ]; then apt-get update && apt-get install -y --no-install-recommends ccache && rm -rf /var/lib/apt/lists/*; fi

# Engine source + build recipe (deps/ already baked into openmw-builder).
COPY openmw            /build/openmw
COPY fsroot            /build/fsroot
COPY wasm-build        /build/wasm-build
COPY configure-openmw.sh /build/configure-openmw.sh
# NOTE: the static play/*.html + streamfs.js are copied in the RUNTIME stage (from context), NOT here
# — editing them must not invalidate this compile layer and trigger a full ~13-min recompile.

# configure → FULL clean compile → out-of-band link (emits openmw.{js,wasm,data}, preloads fsroot@/
# minus gamedata/, plus the demo package openmw-demo.{js,data} from fsroot/gamedata, OT3-1072)
# → brotli siblings. Mirrors the local build (configure-openmw.sh + wasm-build/{link-openmw.sh,make_br.sh}).
# NOTE: NO build-wasm cache mount — deliberately. Docker COPY preserves source mtimes, so a cache mount
# holding objects from a prior run made ninja report "no work to do" and LINK STALE OBJECTS into a
# broken openmw.wasm (null-function crash at runtime) even though the source had changed. A clean
# compile every build (~13 min) is slower but deterministic and correct — non-negotiable for releases.
# PARALLELISM IS MEMORY-BOUND, NOT CORE-BOUND. ninja defaults to nproc+2, which on the 32-core
# builder means 34 concurrent clang processes against 15.5 GB of RAM. OpenMW translation units
# peak around 1-2 GB each, so the box runs out and the kernel OOM killer takes the largest
# process it can find -- which is Jenkins itself:
#
#   oom-kill: ... global_oom, task=java
#   Out of memory: Killed process 388785 (java)
#
# The build then dies with "exit code -1" and no compiler error, because nothing was wrong with
# the code -- the CI server was killed underneath it. Two builds were lost to this before the
# kernel log was read.
#
# 8 fits comfortably at ~1-2 GB a job. Override BUILD_JOBS on a bigger box, and budget by RAM
# rather than by core count.
ARG BUILD_JOBS=8
# OT3-245 (WG3): 1 bakes the opt-in dual-renderer engine (emdawnwebgpu + the WG4 device bring-up,
# wasm-build/link-openmw.sh reads OMW_WEBGPU from this ARG's environment). It still runs WebGL2
# unless the page asks for WebGPU (?renderer=webgpu, or the server's [renderer] default). Default 0:
# the engine is unchanged. Production passes 1 (deploy/build-prod.sh, OT3-2124).
ARG OMW_WEBGPU=0
RUN --mount=type=cache,target=/ccache,id=omw-wasm64-ccache \
    CCL='' \
 && if [ "$CCACHE" = 1 ]; then export CCACHE_DIR=/ccache CCACHE_MAXSIZE=3G; CCL='-DCMAKE_C_COMPILER_LAUNCHER=ccache -DCMAKE_CXX_COMPILER_LAUNCHER=ccache'; ccache -z; fi \
    # Hermetic guard: fsroot/gamedata (the ?nomw demo) is gitignored, so a clean actions/checkout
    # omits it and the link would silently bake an EMPTY demo (green build, broken ?nomw). Fail loud
    # instead — the build context must carry the rsynced gamedata.
 && { test -n "$(ls -A fsroot/gamedata 2>/dev/null)" || { echo 'FATAL: fsroot/gamedata is missing/empty — the ?nomw demo would bake empty. Ensure it is rsynced into the build context.' >&2; exit 1; }; } \
 && OMW_TEST_HOOKS="$TEST_HOOKS" bash configure-openmw.sh $CCL \
 && BUILD_DIR=build-wasm64 \
 && ninja -C "$BUILD_DIR" -j "${BUILD_JOBS:-8}" components openmw-lib \
 && { [ "$CCACHE" != 1 ] || ccache -s; } \
 && OMW_TEST_HOOKS="$TEST_HOOKS" OMW_DEMO_REQUIRED=1 bash wasm-build/link-openmw.sh \
 && mkdir -p play \
 && cp "$BUILD_DIR"/openmw.js "$BUILD_DIR"/openmw.wasm "$BUILD_DIR"/openmw.data "$BUILD_DIR"/openmw.js.symbols play/ \
    # OT3-1072: the free ?nomw demo is its own package now (link-openmw.sh -> package-demo.sh),
    # out of openmw.data, which every online player downloads.
 && cp "$BUILD_DIR"/openmw-demo.js "$BUILD_DIR"/openmw-demo.data play/ \
 && bash wasm-build/make_br.sh

# ---- modlib (OT3-293) -----------------------------------------------------------------------
# The shared mod module (server/src/modlib) bundled for the browser as modlib.mjs, which the
# single-player mod manager imports beside index.html. Built from source here, never copied in
# by hand: only esbuild (at the version server/package-lock.json pins) and src/modlib/ are
# needed, through the same options file `npm run build` uses (server/modlib-build.mjs).
FROM node:22-alpine AS modlib
WORKDIR /m
COPY server/package-lock.json ./
RUN npm install --no-save --no-package-lock --ignore-scripts --no-audit --no-fund \
      "esbuild@$(node -p "require('./package-lock.json').packages['node_modules/esbuild'].version")"
COPY server/modlib-build.mjs ./
COPY server/src/modlib ./src/modlib
RUN node modlib-build.mjs /m/modlib.mjs

# ---- runtime ---------------------------------------------------------------------------------
FROM caddy:2-alpine AS runtime
# Web root: the built engine artifacts (raw + .br — both needed; Range uses raw, full GET uses .br)
# plus the tracked HTML/JS. The demo dataset, if any, is mounted at /srv/data.
# Static web files straight from the build context. gen-wgsl.txt (OT3-2589, ?wgen=1 only) may be missing: a wildcard beside
# named files may find nothing.
COPY play/index.html play/launcher.html play/storagealias.js play/l10n.js play/streamfs.js play/waitoverlay.js play/spsaves.js play/spmods.js play/mods.html play/import-save.html play/gpu-back.html play/gpu-pipelines.txt play/gen-wgsl.txt* /srv/
# The shared page theme (play/ui/omw-theme.css + OpenMW's OFL fonts): every page links /ui/omw-theme.css.
# play/ui-dev (the theme preview and the overlay-states screenshot page) is deliberately not copied.
COPY play/ui /srv/ui
# The single-player mod manager's rules, from the modlib stage above (OT3-293).
COPY --from=modlib /m/modlib.mjs /srv/
# Built engine artifacts from the builder stage (raw + .br).
COPY --from=builder /build/play/openmw.js      /build/play/openmw.js.br      /srv/
COPY --from=builder /build/play/openmw.wasm    /build/play/openmw.wasm.br    /srv/
COPY --from=builder /build/play/openmw.data    /build/play/openmw.data.br    /srv/
# OT3-1072: the free ?nomw demo's package; version-engine.sh moves it to /srv/demo/<its hash>/.
COPY --from=builder /build/play/openmw-demo.js /build/play/openmw-demo.js.br /build/play/openmw-demo.data /build/play/openmw-demo.data.br /srv/
# Beside the engine it names, so e/<hash>/openmw.js.symbols resolves that build's crash stacks.
COPY --from=builder /build/play/openmw.js.symbols /srv/

# Content-version the engine: move openmw.{js,wasm,data}(+.br) into /srv/e/<hash>/ and stamp that hash
# into /srv/index.html, so no cache can ever serve a mismatched mix of two builds (the null-function
# crash). The demo package goes to /srv/demo/<its own hash>/ (OT3-1072). Alpine busybox has
# sh/sed/sha256sum. index.html stays no-cache and points at the current dirs.
COPY wasm-build/version-engine.sh /tmp/version-engine.sh
RUN PLAY=/srv sh /tmp/version-engine.sh && rm /tmp/version-engine.sh \
 && mv /srv/openmw.js.symbols "/srv/e/$(cat /srv/engine-version.txt)/"

COPY deploy/Caddyfile /etc/caddy/Caddyfile
EXPOSE 8080
