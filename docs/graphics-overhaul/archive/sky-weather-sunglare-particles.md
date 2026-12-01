# Sky, weather, sun glare and particles

Area: sky/weather/particles. Tickets: OT3-925 (sun flash and glare on WebGL2, default on), OT3-1009
(Ashstorm/Blight fallbacks), OT3-249 (WG7), OT3-963 (distortion bin), OT3-1013/s1013 (soft
particles). Priority: **P2** (weather particle occlusion), **P3** (the rest).

## Current state

- **Sky:** vanilla sky meshes, sky blending into the far plane (`sky blending = true`, start 0.9),
  `match sunlight to sun = true`. The s989 noon stills show the vanilla cloud layer and a clean
  horizon blend (`~/opentes3-work/logs/wg-1d7e11cf-evidence/s989/seyda-neen/webgl2-coast.png`).
- **Sun flash and glare** on WebGL2 since 2a66582d (OT3-925, `[Video] web sun glare = true`):
  WebGL2 has no `SAMPLES_PASSED`, so `skyutil.cpp`'s `GridQueryGeometry` draws the sun quad as 16
  cells, one `ANY_SAMPLES_PASSED` boolean query each, read a frame or more later (no stall).
  `?sunglare=0` is the A/B base. s990 (`look925`) measures it facing the sun. WebGPU has the same
  substitute (WG7, unbaked).
- **Weather:** all ten weathers with their Morrowind.ini fallbacks (OT3-1009 added Ashstorm and
  Blight); rain and snow are particle systems; `[Shaders] weather particle occlusion` is at the
  engine default **false**, so rain falls through roofs and bridges (the occlusion's depth map was
  broken on the web until OT3-1014 made `orthoDepthMap` NEAREST).
- **Particles:** `soft particles = true` (fade at intersections, the opaque depth exists since
  OT3-962), `particle point lighting = true` (smoke and fire lit by nearby lamps, not black quads).
  The "black square smoke" bug of the indexed-blend MRT is fixed by keeping pass normals off
  (`postprocessor.cpp`). Particles are CPU-simulated by osgParticle (per-frame vertex upload).

## Improvement 1 (P2): weather particle occlusion on

With OT3-1014's NEAREST depth fix, `weather particle occlusion = true` should now keep rain out of
covered spaces (under Balmora's arches, the Vivec cantons' overhangs, inside open-roofed ruins). It
renders an orthographic depth map from above (one extra small pass when it rains).
**Cost:** a page setting + an s1000 rain A/B (`?occl=1`), 1 day. Frame time: one small depth pass in
rain only (~0.3-1 ms CPU for the cull/draw). **Risk:** a missed occluder lets rain through as
today; multiplayer none. **Needs:** no rebake for the setting if the page writes it; WebGPU needs the
ortho depth bound as on GL (OT3-1012 handles the depth binding).

## Improvement 2 (P3): sky

- A higher-resolution or animated cloud layer, volumetric clouds (zesterer's OpenMW shader is the
  community reference): not vanilla, GPU heavy, and the omwfx sky hooks need normals/depth the web
  lacks. Not proposed.
- Stars and moons already draw; a subtle bloom on the moons is covered by
  `post-tonemap-bloom-grading.md`.

## Improvement 3 (P3): particle cost

Torches are the third-costliest placed model by world cost (`light_tikitorch00.nif`: 9 draws, 3
particle systems, 1457 placements, `docs/MESH-HANDFIX.md` row 3), sconces rows 17 and 21. Each
particle system is a separate draw and a per-frame CPU update. Options: cull particle systems beyond
~2-3k units (the flame's glow sprite stays), or merge a torch's three emitters into one system in the
mesh fix list. Measure with the draw counter first (`perf-cpu-draw-calls.md`).

## How-to

Order: S1 (weather particle occlusion: a page setting plus the WebGPU permutations; one bake for WebGPU only) -> S3
(particle distance cut, shares its engine change with `effects-spell-vfx.md` E2) -> S2 (sky, see `realism-track.md`
R8). The sun glare (OT3-925) is done and stays as is.

### S1 (P2): weather particle occlusion on

What exists: `[Shaders] weather particle occlusion` (`components/settings/categories/shaders.hpp:47`, default false in
`files/settings-default.cfg:535`), read by `SkyManager` (`apps/openmw/mwrender/sky.cpp:292`, enabled with the rain at
:478 and the NIF weathers at :761) and `PrecipitationOccluder` (`apps/openmw/mwrender/precipitationocclusion.cpp`: a
256 x 256 `DEPTH_COMPONENT24` ortho map from above, NEAREST on the web since OT3-1014, :104-110); the shaders discard
in `objects.frag` under `@particleOcclusion` (`fsroot/resources/shaders/compatibility/objects.frag:113-126`).

1. **Page:** a TIER column `occl`: low false, mid true, high true (low laptops are CPU-bound and the occluder adds a
   cull and draw pass of `Mask_Scene|Object|Static` while it rains). In the `[Shaders]` lines (beside `soft particles`,
   `play/index.html:3256`): `'weather particle occlusion = ' + (/[?&]occl=([01])\b/.test(location.search) ?
   (RegExp.$1 === '1' ? 'true' : 'false') : (TIER.occl ? 'true' : 'false')) + '\n'`.
2. **WebGPU permutations:** with the setting on, the rain and the NIF weather particle systems compile with
   `particleOcclusion=1` (`components/shader/shadervisitor.cpp:783-785`). Add those keys beside the existing ones in
   `wasm-build/webgpu/permutations.mjs` (the `'weather particle (rain)'`, `'weather particle'` and `'weather particle
   additive'` entries, :139-141, plus `particleOcclusion: true` variants), then regenerate: `bash
   wasm-build/webgpu/fetch-shader-tools.sh && node wasm-build/webgpu/permutations.mjs && node
   wasm-build/webgpu/wgsl-bake.mjs`; `server/test/webgpu-wgsl.test.ts`. Without this s1000 FAILS on WebGPU (it requires
   every weather particle key to be in the corpus). The ortho depth binding on WebGPU is OT3-1012's.
3. **A/B in s990:** `wasm-build/look-ab.mjs` `SETTING_OF.occl: ['Shaders','weather particle occlusion', v => Number(v)
   === 1 ? 'true' : 'false']`; a ticket with `weather: 'rain'` and two new covered views in the Bitter Coast region
   (the forced weather reaches it: two roofed spots in Seyda Neen, e.g. a dock shed and a porch; read the poses from
   the refs as `SPOTS.hill` was picked) plus `street` as an open control; variants `high-occl0` / `high-base` and
   `mid-occl0` / `mid-base`. `server/test/lookab.test.ts` checks the page writes the key per variant.
4. **Run:** `MEASURE_ON=1 MEASURE_LOOK_TICKETS=<id> SCENARIOS="s990"` on a TEST bake; and s1000
   `HARNESS_RENDERER=both` on an `OMW_WEBGPU=1` bake (rain, thunder, ash states).

Pass: in the covered views no rain streak below the roof line in the base shots (the occl0 shots have them), the open
`street` view unchanged (ssim >= 0.95 against occl0), frame p50 cost in rain <= +1 ms on high and mid; s1000 passes on
both renderers (no `[gpu] wgsl miss`). Cost: GPU +256 KB depth, a 256 x 256 depth pass while it rains; CPU ~0.3-1 ms
in rain only; download 0. Needs: no engine rebake for WebGL2 (page only); an `OMW_WEBGPU=1` bake with the regenerated
`wgsl/out` for WebGPU.

### S2 (P3): sky

The cheap part (horizon scattering tint, a parallax cloud layer) is `realism-track.md` R8's how-to. Volumetric clouds
are not proposed.

### S3 (P3): particle cost (torches, sconces)

1. Count first: s990's OT3-964 machinery with `?glcount=1` at a torch-lit night view (s1280's `balmora-street` pose at
   hour 23), `glDraws` per frame.
2. `handleParticleSystem` (`components/nifosg/nifloader.cpp:1395`): `partsys->setFreezeOnCull(true)` and the
   `SceneUtil::DistanceCullCallback` of `effects-spell-vfx.md` E2 on the particle system's node, with its own setting
   `[Video] web particle distance` (low 2048, mid 3072, high 4096; `?pdist=0` off). Flames beyond it disappear but the
   torch mesh and its light stay (a glow sprite that is a shape, not a particle system, stays too: check
   `light_tikitorch00.nif` with the s990 still).
3. Merging a torch's three emitters needs a new fix-list kind that rewrites particle controllers: not proposed.
4. Test: the s990 view before/after: `glDraws` drops by the culled systems; the torches within the distance look the
   same (ssim of the near half of the frame >= 0.98); s1280 `DRAWUP_PLACES=balmora-street DRAWUP_HOURS=night`: no new
   `pop` finding at the cut distance (if there is one, add a 10% alpha fade in the cull callback's last band).

Cost: saves 3 draws and a CPU update per torch beyond the distance; GPU 0; memory 0. Needs: engine rebake (C++ only, no
WG5).
