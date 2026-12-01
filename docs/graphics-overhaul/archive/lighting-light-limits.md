# Point lights: the per-object light cap, light pops and the way past them

Area: lighting. Tickets: OT3-1045 (light pops), OT3-1032 (the draw-up), OT3-1049 (light-list cache
keyed by ids). Priority: **P1** (the stability fix in "Improvement 1" and the measurement), **P2**
(clustered lighting on WebGPU), **P3** (clustered lighting on WebGL2 through a data texture).

## Current state

- **One lighting path on both renderers: per-object uniforms.** `LightManager`
  (`openmw/components/sceneutil/lightmanager.cpp:379-400`) enables clustered lighting only when the
  GLSL version is 430 or more (SSBOs). WebGL2 is GLSL ES 3.00, so every object gets one
  `LightBuffer` uniform array of `[Shaders] max lights` entries and a `PointLightCount`. The WebGPU
  renderer (OT3-1029) records the same GL programs translated to WGSL, so it inherits the same path.
  The upstream base is OpenMW 0.52 (`openmw/CMakeLists.txt:86-87`), which has no "lighting method"
  setting any more: the old FFP/"shaders compatibility" choice is gone, the per-object path and the
  clustered path are what is left.
- **How an object's list is picked** (`lightmanager.cpp:745-772`): every light whose view-space
  sphere (radius x `light radius multiplier` 1.75) intersects the object's bound is a candidate; when
  there are more than `max lights`, they are sorted by `radius / distance^2` from the bound's
  centre and cut. A terrain chunk and an object-paging chunk are ONE object, and the quadtree resizes
  them as the player walks, so the winners change with the chunk: the "lamp pool comes and goes"
  pop of OT3-1045.
- **The web value is 32** since 9058ab79 (`play/index.html` `max lights`, every tier; `?maxlights=N`
  QA). The commit counted the retail exteriors: at 16, 15 half-cell chunks (Balmora -3,-2 and ten
  other town cells) were reached by more than 16 lamps (worst 26); 48 whole-cell chunks (worst 46).
  At 32 no chunk of half a cell or less overflows; three whole-cell chunks still do, out where
  lights fade. Test: `server/test/shadingpop.test.ts`.
- **Light fade:** `maximum light distance = 8192`, `light fade start = 0.85` (engine default).
  F46 in `play/index.html` records that 4096 broke s64 (real key input) for an unexplained reason;
  nobody may retry it without that explanation.
- **Flicker:** `components/sceneutil/lightcontroller.cpp` updates flicker/pulse at 15 fps "like
  vanilla"; nothing web specific.
- **Not proven yet:** the 32 cap is unbaked as of 2026-12-01 (9058ab79 needs an engine rebake), and
  s1280 (the draw-up that would see a pop while walking) has never run (no log under
  `~/opentes3-work/logs`).

## Improvement 1 (P1): make the cut stable, not just rarer

32 makes overflow rare, but where it still happens (whole-cell chunks, Vivec's cantons with 44 light
refs in the Waistworks, mods) the pop is the same. Two small engine changes, both inside
`LightListCallback::pushLightState`:

1. **Sort by a quantity that does not depend on the chunk's size.** Today the key uses the
   distance to the *bound's centre*; a chunk that splits moves its centre by up to half a cell, so
   the order flips. Use the distance from each light to the nearest point of the bound (0 for a light
   inside it) and break ties by the light's radius, then by its id. A light that reaches the middle of
   a wall keeps winning whether the wall is in a 1-cell or a 1/2-cell chunk.
2. **Hysteresis per drawable:** keep last frame's list (the callback already has `mLastFrameNumber`)
   and only evict a light when a newcomer beats it by a margin (say 20% of the key). This removes the
   frame-to-frame flip when two lamps are nearly equal, the case the 1.75 radius multiplier makes
   common.

Both are CPU-only (a sort that already runs), no shader change. The light-list StateSet cache
(`getLightListStateSet`) is keyed by the list, so a stable list also means fewer distinct StateSets
per frame (less of the 2 KB upload per distinct list that 9058ab79 mentions). OT3-1049 (the cache is
keyed by light ids only, so an RTT camera with another view reuses the main view's positions) is the
same function and should be fixed in the same change.

**Cost:** half a day of engine work plus a host test of the sort (a chunk split must not change the
winners). Frame time: neutral or slightly better (fewer distinct lists). Memory: none.
**Risk:** browser none beyond any engine change; multiplayer none (visual only, the sim peer does not
render). **Needs:** an engine rebake (C++). **Licence:** none.

## Improvement 2 (P2): clustered lighting on the WebGPU renderer

The fork already carries upstream 0.52's clustered path ("Project Magnus", upstream #6900:
volume-tiled forward shading; `initClustered`, `maxLightsPerCluster`, `lightmanager.cpp:207-256`).
Upstream builds the clusters on the GPU with compute shaders (`core/lighting/cluster.comp`,
`cull.comp` through `osg::DispatchCompute`) and reads them from SSBOs at bindings 1-5; it is shut
off here because GLSL ES 3.00 has neither compute nor SSBOs. **WebGPU has both** (compute pipelines,
storage buffers), so on the WebGPU renderer the same algorithm can run: a light storage buffer, the
two compute passes, and the scene shaders reading per-cluster index lists. That ends the per-object
cap and the pops entirely on WebGPU, and it removes the per-object light uniform upload that
OT3-1023/1025 measured as part of the per-draw cost.

How: (a) translate `cluster.comp`/`cull.comp` and the clustered scene permutation
(`lightingMethodClustered=1`) through the WG5 pipeline (`wasm-build/webgpu/permutations.mjs`,
`wgsl-bake.mjs`); compute stages are new to that bake; (b) the bridge records the `DispatchCompute`
drawables as WebGPU compute passes before the scene pass and binds the cluster buffers once per pass
(group 0), not per draw; (c) `LightManager` gets an `OMW_WEBGPU` branch that sets
`mSupportsClustered` when the WebGPU device is up.

**Cost:** about 2-3 weeks (compute stages in the WG5 bake are new, the bridge's compute recording,
the binding, s1280 and s989 on both renderers). Frame time: expected lower on WebGPU in towns (one buffer instead of per-object uniform
blocks); GPU cost per fragment rises a little in dense clusters. Memory: a few MB of buffers.
**Risk:** WebGPU only, behind the opt-in; WebGL2 unchanged, so the two renderers would light towns
slightly differently (s989 parity thresholds would need to accept it, or WebGL2 keeps a 32 cap that
rarely differs). **Needs:** an `OMW_WEBGPU=1` engine bake and a wgsl/out regeneration.
**Licence:** none (GPL code already in the tree).

## Improvement 3 (P3): clustered lighting on WebGL2 through textures

WebGL2 can emulate the SSBO with an `RGBA32F` data texture (lights) and an `R32UI`/`RG32UI` texture
(cluster index lists), read with `texelFetch`; three.js-style forward+ demos do this. It is a real
rewrite of `lighting_fragment_impl.glsl` for the web and its uploads are per frame
(`texSubImage2D`). Only worth it if a town with mods (Tamriel Rebuilt) shows pops at 32, or if the
per-object uniform upload shows up in a WebGL2 profile. Effort: 2-3 weeks. Rebake: engine.

## What to measure first

(2026-12-01: the bake of 7cc68555 carries 9058ab79; the exact runs, the night-blind detector thresholds and the missing `__omwLightStats` hook are in `lighting-dark-to-light-s1280.md`.)

s1280 on a bake that has 9058ab79, `DRAWUP_HOURS=night DRAWUP_PLACES=balmora-street,vivec-canton`,
reading the `pop`/`flip` findings with `window.__omwLightStats` beside them. If nothing pops at 32,
Improvement 1 drops to P2.

## How-to

Correction (2026-12-01, how-to pass): Improvement 2 says compute stages are new to the WG5 path; the WebGPU bridge already
records compute (`Scene::dispatch`, `wasm-build/webgpu/wgpu_scene.cpp:3677`) for WG8's hand-written ripple shaders
(`wasm-build/webgpu/wgsl/templates/core/ripples_*.comp.wgsl`), so only the two lighting templates and the storage-buffer
scene permutation are new.

Order: H0 (measure, no rebake) -> H1 (one engine change, one rebake) -> H2 (WebGPU only, after WebGPU matches WebGL2's
frame time) -> H3 (only if H0/H1 leave pops at 32 with mods).

### H0: measure before touching the engine (no rebake)

On the bake of 7cc68555 (carries 9058ab79, the 32 cap), in a sweep worktree pinned to it, idle box:

```
MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s1280" DRAWUP_HOURS=night \
  DRAWUP_PLACES=balmora-street,vivec-canton,vivec-waistworks,balmora-mages DRAWUP_INTERIORS=all \
  SRC=<wt> HOST_SRC=<wt> ENGINE_TAG=<engine> PEER_TAG=<peer> LOG=<file> bash ci/jenkins/run-harness.sh
```

Read `wasm-build/harness-out/drawup/webgl2-findings.json`: rows of kind `pop` or `flip` in the `turn` and `walk`
sequences of those places whose magnitude is above the same place's `still` control. None: H1 drops to P2 (do it with
OT3-1049 anyway, it is the same function). The night-blind detector thresholds are fixed first
(`lighting-dark-to-light-s1280.md` how-to); without that the night rows undercount.

### H1 (P1): a stable light cut, hysteresis, OT3-1049 (one change)

Files: `openmw/components/sceneutil/lightmanager.cpp` `LightListCallback::pushLightState` (:703-783; the sort is
:758-773), `LightManager::getLightListStateSet` (:543, the cache key :549-552), `LightManager::update` (:509-520, clears
the per-frame vectors), `lightmanager.hpp` `LightListCallback` members (:366-370); new
`openmw/components/sceneutil/lightcut.hpp`.

1. **A pure cut function** in `lightcut.hpp` (header-only, `osg::BoundingSphere` only, so it builds on the host):
   `struct LightCandidate { int id; float radius; float gap; };` with
   `gap = max(0, |c_light - c_node| - r_node) / r_light` (0 for every light that touches or is inside the bound: the
   value no longer moves when a terrain or paging chunk splits). `std::vector<int> cutLights(candidates, prevIds,
   maxLights, margin)`: order by `gap` ascending, then `radius` descending, then `id` ascending (deterministic);
   take the first `maxLights`; then **hysteresis**: a light in `prevIds` that just fell out stays and evicts the
   weakest newcomer unless that newcomer's gap is smaller by more than `margin` (relative). Return the kept ids
   sorted by id (an order-free list, so two objects lit by the same set share one cached StateSet).
2. **Call it** in `pushLightState` in place of the `std::sort` + `resize` (only when `mLightList.size() > maxLights`,
   as today); rebuild `mLightList` from the kept ids.
3. **Keep last frame's ids, not pointers:** add `std::vector<int> mPrevLightIds` to `LightListCallback` (not copied
   by the copy constructor). The `LightSourceViewBound*` in `mLightList` point into `mLightsInViewSpace`, which
   `LightManager::update` clears every frame: they must never be read a frame later.
4. **OT3-1049 in the same change:** make the `mLightListStateSetCache` key `(viewMatrix, ids)` (a
   `std::pair<const osg::RefMatrix*, std::vector<int>>`): today an RTT camera (water reflection) gets the main view's
   StateSet back from the cache, with positions in the wrong view space. The cache is cleared per frame, so a pointer
   is a safe identity.
5. **Setting and A/B knob:** `SettingValue<float> mWebLightHysteresis{ mIndex, "Shaders", "web light hysteresis" }` in
   `components/settings/categories/shaders.hpp` (beside `mMaxLights`, :41) and `web light hysteresis = 0.2` in
   `files/settings-default.cfg` (beside `max lights`, :513); read once in the `LightManager` constructor. Page
   (`play/index.html` beside `max lights`, :3186): `'web light hysteresis = ' + ((/[?&]lighthyst=([0-9.]+)/.exec(
   location.search)||[])[1] || '0.2') + '\n'`. `?lighthyst=0` = stable sort without hysteresis.
6. **Stats for s1280:** under `#ifdef __EMSCRIPTEN__`, once a second from `LightManager::update`, publish
   `globalThis.__omwLightStats = {objects, overCap, maxCandidates, changes, lists}` with `EM_ASM` exactly as
   `objectpaging.cpp:855-868` publishes `__omwPagingStats` (`changes` = drawables whose kept ids differ from
   `mPrevLightIds`; `lists` = cache size). `wasm-build/drawup.mjs:184` already records it per frame.

Tests:
- Host gtest: `wasm-build/light-hosttest/run.sh`, a copy of `wasm-build/nif-hosttest/run.sh` (g++, the OSG headers of
  `deps/wasm64`, the pinned googletest), test file `openmw/apps/components_tests/sceneutil/testlightcut.cpp`: (a) a
  node sphere and its two halves with 40 lights at cap 32: a light reaching a half is kept in the half whenever it
  is kept in the whole; (b) two lights 1% apart alternating every frame: 0 swaps at margin 0.2, a swap every frame at
  0; (c) the result does not depend on the input order. `ci/capped.sh 4 -- bash wasm-build/light-hosttest/run.sh`.
- `server/test/shadingpop.test.ts`: pin that the page writes `web light hysteresis` and that `lightmanager.cpp` calls
  `cutLights` (its existing source-pin style). `ci/capped.sh 4 -- npx tsx --test test/shadingpop.test.ts`.
- Harness on the rebake: H0's command. Pass: no `pop`/`flip` finding at the four places above the still control, and
  `lights.changes` 0 in every `still` sequence's `frames.json`. Stress: s989 with `MEASURE_AB_QUERY="&maxlights=8"`
  (`MEASURE_SCENES="Balmora;Vivec"`), old bake against new: findings and visible pops drop. s64 (real input) must stay
  green (F46's unexplained break). On an `OMW_WEBGPU=1` bake, s1280 with `HARNESS_RENDERER=both` once.

WebGPU: no GLSL change, so no WG5 regeneration; the WebGPU bake compiles the same C++.
Cost, all tiers alike: CPU at most today's sort (only objects over the cap), 32 ints per lit drawable, often fewer
distinct StateSets (fewer 2 KB uniform uploads); GPU 0; download 0. Needs: engine rebake. Peer: no rebuild needed
(it renders nothing).

### H2 (P2): clustered lighting on the WebGPU renderer

Files: `lightmanager.cpp:373-399` (`mSupportsClustered = supportsSSBO`), its clustered cull path (the `DispatchCompute`
nodes for `core/lighting/cluster.comp` and `cull.comp`, around :150-300), `fsroot/resources/shaders/lib/light/
bindings.glsl` (SSBO bindings 1-5); WebGPU: `wasm-build/webgpu/wgsl-bake.mjs:86-87` (`NOT_ON_WEB` entries of the two
`.comp`), new `wasm-build/webgpu/wgsl/templates/core/lighting/{cluster,cull}.comp.wgsl` (hand-written like the WG8
ripple templates), `wasm-build/webgpu/permutations.mjs:53` (`lightingMethodClustered: '0'`), `wgpu_scene.cpp`
`Scene::dispatch` and the storage-buffer bindings.

1. `[Shaders] clustered lighting` already exists (`shaders.hpp:33`, default false). The page writes it `true` only on
   the WebGPU renderer (`?clustered=0` turns it off for the A/B); WebGL2 never gets it.
2. `#ifdef OMW_WEBGPU` in the `LightManager` constructor: `mSupportsClustered` true when the WebGPU device is up.
3. Hand-write the two compute templates in WGSL (storage buffers for lights, clusters, indices), drop them from
   `NOT_ON_WEB`, add the `lightingMethodClustered=1` scene permutations to `permutations.mjs`, regenerate:
   `bash wasm-build/webgpu/fetch-shader-tools.sh && node wasm-build/webgpu/permutations.mjs && node
   wasm-build/webgpu/wgsl-bake.mjs`. The bridge binds the cluster buffers once per pass (group 0), not per draw.
4. Tests: `server/test/webgpu-wgsl.test.ts` (host corpus end to end, ~35 s, with the clustered keys),
   `server/test/omwfxreserved.test.ts` (reserved words; `.comp` is not scanned). Harness: s989
   `HARNESS_RENDERER=both MEASURE_SCENES="Balmora;Vivec"` (parity ssim >= 0.80, WebGPU frame p50 in Balmora no worse
   than before), s1280 `HARNESS_RENDERER=both DRAWUP_HOURS=night`: zero `pop` findings on WebGPU.

Cost: WebGPU only (mid/high in practice); GPU ~0.1-0.3 ms for the two compute passes, a few MB of buffers; CPU lower in
towns (no per-object light uniforms). Needs: an `OMW_WEBGPU=1` engine bake and a `wgsl/out` regeneration. 2-3 weeks.

### H3 (P3): clustered lighting on WebGL2 through textures

Only if H1 leaves pops in a modded town at 32: lights in an `RGBA32F` texture, cluster lists in an `RG32UI` texture,
`texelFetch` in `fsroot/resources/shaders/lib/core/lighting_fragment_impl.glsl` behind a new `@lightingMethodTexture`
define, both uploaded per frame with `texSubImage2D`; WG5 regeneration as in H2. Test as H2 on WebGL2. Cost: ~0.3-0.5
ms CPU upload per frame, GPU similar to today. Engine rebake. 2-3 weeks.
