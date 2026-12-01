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
