> Superseded in part by pass 48 (appended below): the builder was rebuilt (`cf9663efbbce`, 2026-12-04), so OT3-1162 (Shipped) now reaches players with the next engine bake; the title's "never reached an engine image" is history. RC2 (OT3-1507) is still open.

# OSG reference counts still go through a pthread mutex: the OT3-1162 fix never reached an engine image

> **Rebuild (pass 328): obsolete, steps 1 to 3.** What is left (RC2) shrinks with every draw that leaves OSG. Do not start it for WebGPU.

Pass 46 (2026-12-04), following pass 45's lead: `__pthread_mutex_lock` + `unlock` cost 0.8-1.1 ms of self time
a frame, called from cull (`CullVisitor::reset`, `createOrReuseRenderLeaf`, `pushModelViewMatrix`,
`StateGraph::prune`/`~StateGraph`) and from `WgRenderLeaf::render`. Priority **P1**. It costs nothing to fix and
saves CPU on every tier and on both renderers.

## What we have now (evidence, run-free)

- OT3-1162 (`5bb0df6da`, 2026-12-01 06:22) makes `wasm-build/build-osg.sh` configure OpenThreads with
  `_OPENTHREADS_ATOMIC_USE_GCC_BUILTINS`. Before that, `osg::Referenced::ref()`/`unref()` lock and unlock the
  object's own `OpenThreads::Mutex` on every `ref_ptr` copy, assignment and release. The host's `deps/wasm64` was
  rebuilt at 07:31 that day, and its `include/OpenThreads/Config` does say `GCC_BUILTINS`.
- **The engine is not built from the host's `deps/wasm64`.** `Dockerfile` builds `FROM openmw-builder64:1`, and
  `Dockerfile.builder64` copies `deps/wasm64` in when *that* image is built. The local `openmw-builder64:1` was
  built on **2026-11-15 23:50** and never rebuilt. Inside it, `/build/deps/wasm64/include/OpenThreads/Config`
  still says `#define _OPENTHREADS_ATOMIC_USE_MUTEX`.
- The wasm confirms it.
  - Production engine `aff207e17a53` (`opentes3:prod`, 2026-12-03): `osgUtil::CullVisitor::reset()` contains
    **no** atomic instructions and 6 `call_indirect`. Each inlined `unref()` is
    `if (_refMutex) { _refMutex->lock() /* vtable +24 */; --_refCount /* plain i32 at +16 */; unlock }`, then
    `call signalObserversAndDelete` when the count reaches 0.
  - The Dec 1 profiled build (`wgbeat10`, 10:15) is the same.
  - `OpenThreads::Mutex::lock` is virtual, so it has no direct callers. V8 inlines it into its callers, and that
    is why the profile folds the callers away.
- So OT3-1162's ~6% of cull + draw CPU (osg-bench) is still being paid in production. It matches the 0.8-1.1
  ms/frame of mutex self time. Each lock is uncontended (the viewer is `SingleThreaded` on the main thread), but
  it is still a CAS, a virtual call and a release a time, tens of thousands of times a frame.
- Inside the builder, everything (OSG libs and the engine) uses the old layout consistently. Nothing is
  miscompiled, it is only slow. **Do not** build the engine against new headers with the old libs, or the
  reverse: OT3-1162 changes `osg::Referenced`'s layout.

## Other mutexes on the cull/draw path (static reading, for after the fix)

The fix will not clear the `pthread_mutex` row completely. These locks stay:

| site | lock | per frame |
|---|---|---|
| `Node/StateSet/StateAttribute/Uniform::addParent/removeParent` | with atomics, `getRefMutex()` returns the **global** `Referenced` mutex | each `setStateSet`/`addChild` done per frame (e.g. `StateSetUpdater` double-buffer swaps) |
| `ObserverSet::addRefLock` (`observer_ptr::lock()`), `signalObjectDeleted` | per-object mutex | lock() calls; deaths of observed objects |
| `MWShadowTechnique::cull` | `_viewDependentDataMapMutex` (std::mutex) | 2 a shadowed view |
| `Terrain::BufferCache`, terrain `material.cpp`, `QuadTreeWorld` | std::mutex | per chunk created or looked up |
| `CompositeMapRenderer::drawImplementation` | std::mutex | 3 a frame |
| `Camera::getDataChangeMutex` (CullVisitor 1510, RenderStage 362) | OpenThreads | per RTT camera |
| mimalloc | `mi_lock` in page-map/arena/heap code | slow paths only (new page, page abandon/reclaim); the fast path takes no lock |

`LightManager::getLightsInViewSpace` builds an `observer_ptr<Camera>` per light-list node, but that path
(`getOrCreateObserverSet`, ObserverSet ref/unref) is atomic once OT3-1162 is in. It takes no mutex.

## The fix (no code: a rebuild)

- **RC1 (P1):** rebuild the toolchain image from the current `deps/wasm64`
  (`docker build -t openmw-builder64:1 -f Dockerfile.builder64 --build-arg HOST_REPO_DIR=$PWD .`), then rebake the
  engine. The engine's ccache must miss on the OSG headers: it will, because the header content changed.
- **RC2 (P1, guard):** stop this from happening again.
  - Add a check in `Dockerfile` (builder stage) that fails when
    `/build/deps/wasm64/include/OpenThreads/Config` defines `_OPENTHREADS_ATOMIC_USE_MUTEX`.
  - Add the same check to `deploy/lib/verify-images.sh`, which can test the wasm itself: `osgUtil::CullVisitor::reset`
    must contain `atomic.rmw` (wasm-objdump plus `openmw.js.symbols`).
  - A host-deps fix with no builder rebuild silently does nothing. That is the general lesson here, and
    `build-osg.sh`'s own check only reads the host copy.
- **RC3 (P3, after RC1):** the global-mutex `addParent`/`removeParent`. If the post-fix profile still shows
  >0.2 ms, count the per-frame `setStateSet` swaps (StateSetUpdater) and consider a patch that skips the lock
  under `SingleThreaded`. Measure first.

## Measurement plan

1. **Static, before any run:** after RC1, check that `CullVisitor::reset` in the new wasm has `i32.atomic.rmw.add`
   at the `_refCount` offset and no `call_indirect` pair around it. This takes seconds and needs no bake run.
2. **Profile:** the same frame-profile run as the Dec 1 set (`wasm-build/frame-profile.mjs`, both renderers,
   Seyda Neen/Balmora/Vivec). Expect `__pthread_mutex_lock`+`unlock` self time to fall from 0.8-1.1 ms to
   ≤0.1 ms, and the cull total to fall by about the same.
3. **If a residue is left:** use a call counter rather than `-fno-inline`, because `-fno-inline` changes the timing
   it measures.
   - Under a debug define, wrap `OpenThreads::Mutex::lock` and `std::mutex::lock` with a per-frame counter
     keyed by `__builtin_return_address(0)` → function index, and dump the top 20 once a second, the way
     `omw_debug_*` hooks are done.
   - Resolve the indexes with `openmw.js.symbols`.
   - Keep it TEST_HOOKS-only, so the production image stays clean.
4. **Budget:** s989 on both renderers, p50/p95, same scenes. The change is cost-saving, so it is on for every tier
   with no budget question (`perf-budget.md`).

## Risks

- Browser: none. wasm `-pthread` has lock-free 32/64-bit atomics.
- Multiplayer: none. The client renders only.
- The peer is native and not affected.
- Rebake: yes, engine only, after the builder image rebuild. No new assets and no licence question.

## Audit: what else differs between the builder and the host deps (pass 47)

Pass 47 (2026-12-04) compared the image with the host copy, read-only. It ran `md5sum` over every file of
`/build/deps/wasm64` (16,839 files), `/build/deps/src/bullet3/src` and `/build/deps/src/boost_1_85_0/boost`
(16,492 files) inside `openmw-builder64:1`, and over the same trees on the host.

- **The only difference is OT3-1162.** 34 files differ:
  - `include/OpenThreads/Config`: `_OPENTHREADS_ATOMIC_USE_MUTEX` in the image, `GCC_BUILTINS` on the host.
  - the 33 OSG and OpenThreads archives (`libosg*.a`, `libosgdb_*.a`, `libOpenThreads.a`), all rebuilt on the
    host on 2026-12-01 07:31.
  - Nothing else. Every other archive on the host (Bullet, Boost, Lua, MyGUI, FFmpeg, Recast, LZ4) is still
    dated 2026-10-30, so it is in the image too. The cmake and pkgconfig files match after the builder's path
    rewrite. The Bullet and Boost sources match.
- **No other build fix is waiting.** Since the image was built, the only commits that touch the dependency
  recipe (`build-deps.sh`, `build-osg.sh`, `fetch-deps.sh`, `wasm-build/patches`, `Dockerfile.builder64`) are:
  - OT3-1162 itself;
  - the OT3-675 rename, which changes comments and paths only.
  - Older recipe changes were already in the 2026-10-30 libs. OT3-213's `OMW_BULLET_MT` is off by default, and
    the host Bullet is the default build.
- **The toolchain is the same.** Both use `emscripten/emsdk:6.0.1` (emcc `25e4e8d6`). The image's sysroot cache
  holds the ports warmed at build time (ICU, SDL2, FreeType, HarfBuzz, libpng, libjpeg, zlib, Ogg, Vorbis).
- **Build-time cost only: `emdawnwebgpu` is not in the image.** Every WebGPU bake downloads
  `emdawnwebgpu_pkg-v20260423.175430.zip` from GitHub and compiles it again. That takes about 27 s
  (`bake-webgpu-01d9ab9.log`, 35.4 s to 62.0 s), and a bake cannot run while GitHub is down. The engine it
  produces is not affected.
  - Fix (P3, together with RC1): warm the port in `Dockerfile.builder64` with
    `emcc -m64 -pthread --use-port=emdawnwebgpu /tmp/p.c`, next to the existing ICU/GL/ports warm-up.
- So RC1 (rebuild the builder from today's `deps/wasm64`) brings in exactly OT3-1162 and nothing else. The
  risk of the rebuild is limited to that one change, and its layout break is already described above.

## Status update (pass 48, 2026-12-04): RC1's builder rebuild is done; RC2 and the rebake are still open

- The coordinator rebuilt `openmw-builder64:1` on 2026-12-04 at 01:40 UTC (image `cf9663efbbce`). The old image is
  kept as `openmw-builder64:1-prev` (`2ebc23ab00cf`, 2026-11-15).
- Checked read-only with `docker run --rm` in pass 48: both copies of `OpenThreads/Config` in the new image
  (`/build/deps/wasm64/include` and `/build/deps/src/osg/build-wasm64/include`) now define
  `_OPENTHREADS_ATOMIC_USE_GCC_BUILTINS`, and `_OPENTHREADS_ATOMIC_USE_MUTEX` is undefined. So OT3-1162 is in
  the toolchain.
- It reaches players only with the **next engine bake** from this builder. Then measurement plan step 1
  (`i32.atomic.rmw.add` in `CullVisitor::reset`, no `__pthread_mutex_lock` call) confirms it in the wasm.
- **Still open: RC2**, the guard in `Dockerfile.builder64`/`deploy/lib/verify-images.sh` that stops a stale builder
  from baking mutex ref counts again. Also still open: warming the `emdawnwebgpu` port in the builder (pass 47's
  side finding, P3).
