# Shadows: a 7-15 m reach, hard edges and the "dark to light" line

Area: shadows. Tickets: OT3-1042 (the fade line, fixed in 87c2a84a, unbaked), OT3-1048 (longer
reach with blended cascades, Backlog), OT3-985 (object shadows on mid/high), OT3-251 (WG9 shadows on
WebGPU). Priority: **P1** (reach: towns lose their shadows 15 m away), **P2** (soft edges),
**P2** (night/moon shadow check).

## Current state

- **One cascade.** `play/index.html` writes `number of shadow maps = 1`, `shadow map resolution`
  2048/4096/8192 and `maximum shadow map distance` 512/768/1024 units (7.3/11/14.6 m) for
  low/mid/high, `shadow fade start = 0.6` (87c2a84a), actor + player + terrain shadows on every tier,
  object shadows on mid/high (OT3-985). The comments record why: three PSSM cascades "swam" at their
  split boundaries (2026-07), so the web went to one map, and the distance was halved twice because
  2048 units looked blocky outdoors.
- **Stabilisation** (`openmw/components/sceneutil/mwshadowtechnique.cpp`, `__EMSCRIPTEN__` blocks
  ~1243 and ~1908): a world-up light basis (upstream's view-derived basis spins with the yaw) and
  texel snapping, a per-view grow-only latch so the water/local-map passes do not refit the main
  view's map. s993 (OT3-985) measured no extra swim with object shadows.
- **Filtering:** the shadow map is `DEPTH_COMPONENT24` / `UNSIGNED_INT` on WebGL2 (corrected
  2026-12-01: it read `DEPTH_COMPONENT32F`; `mwshadowtechnique.cpp:557-563`; WebGPU uses
  depth32float layers, WG9) with comparison and `LINEAR` filters (`:568-572`), sampled once with `shadow2DProj`
  (`shadows_fragment.glsl:39`): the GPU's 2x2 bilinear PCF, so a one-texel soft edge only. With
  ~2048 units of map width on 8192 texels (high) a texel is ~0.25 units, so edges are hard and crisp
  near the player; on low (2048 texels for ~1024 units) ~0.5 units.
- **Memory:** 8192^2 x 4 bytes = 256 MB on high, 64 MB mid, 16 MB low (the page's own comment: the
  16384 map was ~1 GB). On the WebGPU dual engine the hidden GL context used to allocate it a second
  time (OT3-920, fixed unbaked).
- **The maintainer's "dark to light shadowing" (OT3-1032):** two root causes were found from the
  code: the fade used view depth, not distance, so turning in place moved the fade line (fixed in
  87c2a84a, radial distance, fade over the last 40%), and the light pops (`lighting-light-limits.md`).
  Neither is baked yet; s1280 is the scenario that will show whether anything is left.
- **Evidence from screenshots:** the s992 night walk
  (`~/opentes3-work/logs/s992early-88b3e8a1-evidence/webgpu-walk/webgl2-region-south.png`, WebGL2,
  cell -2,-7 at night) shows a ~20 px wide black band with stair-stepped edges across a rock face on
  the left. It reads like a shadow cast by a low light (the night sky's directional light) onto a
  surface nearly parallel to it, where one shadow texel stretches over many pixels. Analysed in
  `shadows-night-light-and-band.md`: the steps are shadow texels, but the band is darker than a
  shadow alone explains; s1280 runs A/B at that pose settle it.

## Improvement 1 (P1): reach -- two cascades with a blend band (OT3-1048)

The swim that killed cascades in July was the *boundary* switching resolution while the camera moved.
Today's stabilisation (world-up basis, texel snap per cascade) removes the per-cascade swim; what is
left is the visible seam, which a **blend band** hides: in the last 10-15% of cascade 0, sample both
cascades and mix by distance (upstream OpenMW does not blend; this is a small change in
`shadows_fragment.glsl`, two `shadow2DProj` calls in the band only).

Proposed per tier: high 2 x 4096 covering 0-1024 and 1024-4096 units (14.6 m crisp + 58 m coarse),
mid 2 x 2048 over 0-768 and 768-3072, low unchanged. Memory: high 2 x 64 MB = 128 MB, half of
today's 256 MB, and a longer reach. Fade the far cascade over its last 30% (radial, as 87c2a84a).

**Cost:** 3-5 days (setting, the blend in the shader for both trees, the WG9 WebGPU mirror which
already handles an array of cascades, s993 swim + s990 look + s1280 on both renderers). Frame time:
one more shadow pass (another cull and draw of the casters: CPU, roughly +10-20% of the shadow
pass; object shadows in the far cascade could be limited to big casters by `object paging min size`
style culling). **Risk:** browser: memory down on high, CPU up; swim regressions are measurable with
s993. Multiplayer: none. **Needs:** engine rebake. **Licence:** none.

## Improvement 2 (P2): soft edges (PCF / PCSS-lite)

Replace the single tap with a 4-tap rotated-grid PCF (each tap already bilinear, so 16 effective
samples) in `shadows_fragment.glsl`: softer edges that read less "pasted on", and it hides the
stair-steps of grazing-angle texels (the night rock band). Optionally scale the kernel with distance
(wider far away) so the cascade blend is softer. Cost: 1-2 days; GPU +4 texture fetches per shaded
pixel within the shadow range (iGPU: ~0.3-0.8 ms at 1080p). Rebake: engine (and the WG5 bake).

## Improvement 3 (P2): night and moon light

**Answered 2026-12-01 in `shadows-night-light-and-band.md`:** the night light is the sun's own light on a second east-west orbit (the moons play no part), horizontal at 20:00 and 06:00 because the web matches the light to the hidden sun disc, and nothing fades its shadows; the rock band is analysed there. The first pass's text follows.

Check what directional light casts at night (the sun's light rotated to the moons in `weather.cpp` /
`sky.cpp`, its strength). If the night light is dim but still casts full-strength shadow *ratios*,
shadows at night are as dark as by day relative to the ambient, which is how a black band appears on
a moonlit rock. Upstream behaviour is to fade shadow strength with the sun's intensity; verify the
web does the same and, if not, scale `shadowing` by the night light's diffuse luminance. Cost: 1 day
to read and test with s1280 night. Rebake: engine.

## Improvement 4 (P3): interiors

`enable indoor shadows = true` (engine default) uses the interior's single directional light;
torches and candles cast no shadows (point-light shadows are not in OpenMW). Point-light shadows
(cube maps) are expensive and not Morrowind's look; leave them out.

## How-to

Shader edits go into both trees (`openmw/files/shaders/compatibility/...` and the copy the engine
loads, `fsroot/resources/shaders/compatibility/...`); `server/test/shadingpop.test.ts` pins the
fade callers in both and must be extended with every change below. New settings go into
`settings-default.cfg` + `categories/shadows.hpp` (else `webgfxsettings.test.ts` fails), each
change gets a `WASM_ADAPTATIONS.md` line. WebGPU after every shader change:
`bash wasm-build/webgpu/fetch-shader-tools.sh` (once), set the matching defines in
`wasm-build/webgpu/permutations.mjs` `GLOBAL_DEFINES` (:45-46: `shadow_texture_unit_list`, now
`'0'`), `node wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs`
(regenerates the gitignored `wgsl/out`), recompute the capture-hash fixture entries of the changed
sources (as 87c2a84a did), then `ci/capped.sh 4 -- npx tsx --test test/webgpu-wgsl.test.ts
test/shadingpop.test.ts test/omwfxreserved.test.ts test/webgfxsettings.test.ts` in `server/`.

### 1. Two cascades with a blend band (P1, OT3-1048)

1. Page (`play/index.html`): `TIER` (~2982) gains `shadowMaps` and changes `shadowRes`/`shadowDist`:
   high `2 / 4096 / 4096`, mid `2 / 2048 / 3072`, low `1 / 2048 / 512` (unchanged). The `[Shadows]`
   block (~3122-3148) writes `number of shadow maps = TIER.shadowMaps` (`?shadowmaps=` still wins),
   `shadow fade start = 0.7` for two-map tiers (fade over the far cascade's last 30%: 2867 -> 4096 on
   high) and `split point uniform logarithmic ratio = 0.5` explicitly: with near ~1 and far 4096 the
   PSSM split (`mwshadowtechnique.cpp:1433-1458`) lands at ~1056 units on high, ~800 on mid.
2. Uniform `shadowSplit0`: the radial distance of the first split. In
   `MWShadowTechnique::cull`, when `sm_i == 0` and two maps, take `cascadeFar` (:1452) and set it on
   the per-view stateset beside `maximumShadowMapDistance` / `shadowFadeStart` (:1685-1686); a default
   0 in `ShadowManager` (`components/sceneutil/shadow.cpp:129`).
3. `shadows_fragment.glsl` `unshadowedLightRatio` under a new `#if @shadowCascadeBlend` (define from
   `ShadowManager::getShadowDefines`, `shadow.cpp:169-215`: "1" when two maps and
   `[Shadows] web cascade blend > 0`; "0" in the without-shadows map): sample cascade 0 and cascade 1
   when inside each map, `w = smoothstep(shadowSplit0 * (1 - blend), shadowSplit0, distance)` on the
   radial distance the callers already pass (a circle round the player that turning does not move),
   `shadowing = mix(s0, s1, w)`; outside the band the loop stays as it is (one sample). Uniform
   `shadowCascadeBlend` (default 0.15) from `[Shadows] web cascade blend`, `?shadowblend=F`.
4. Each cascade adds a `shadowSpaceCoords` varying (`shadows_vertex.glsl`): the WG5 bake's
   16-varying check must still pass for the fattest permutation (objects with normal map + 2 maps).
   WebGPU WG9 already lays cascades out as layers of one depth32float array
   (`wasm-build/webgpu/wg_shadows.cpp`); `wasm-build/webgpu/test/wg_shadows_test.cpp` gets a 2-layer case.
5. Harness, in order:
   - s993: `wasm-build/shadow-swim.mjs` `VARIANTS` gain `high-2maps {objshadow:1, shadowmaps:2,
     shadowres:4096, shadowdist:4096}` against `high-objshadow`, the same for mid (add `shadowmaps`,
     `shadowres`, `shadowblend` to `look-ab.mjs` `SETTING_OF`; pinned by `shadowswim.test.ts` and
     `lookab.test.ts`). `MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s993"`.
   - s990 OT3-956 views `ground`, `street` with the same variants (near crispness: 2 x 4096 gives
     cascade 0 about half today's texel density on high; if the sheets show it, 2 x 8192 = 512 MB
     is too much: pull the split nearer with a lower log ratio, e.g. 0.3, instead).
   - s1280 `DRAWUP_PLACES=seyda-street,balmora-street,isles-fields DRAWUP_HOURS=12,19` turn and
     walk: no `seam`/`flip` at ~15 m (the split) and the fade at 40-58 m reads as a gradient.
   - s989 both renderers at Balmora (WebGPU's cascades; frame p50 and GPU memory).
- **Pass:** s993 "not worse" than the one-map base on every leg; no seam finding at the split; the
  street view shows building shadows to ~58 m; WebGPU parity holds.
- **Cost:** high: memory -128 MB (2 x 64 MB instead of 256 MB), CPU +10-20% of the shadow pass
  (one more cull and draw of the casters; ~0.5-1.5 ms in a town), GPU +1 fetch in the band only;
  mid: memory -32 MB, same CPU; low unchanged. Download none. Engine rebake + WG5 bake.

### 2. Soft edges, 4-tap PCF (P2)

1. `shadows_fragment.glsl`: under `#if @shadowPcf == 4`, replace each `shadow2DProj` call (:39)
   with four calls at the rotated-grid offsets (-1.5,-0.5), (0.5,-1.5), (1.5,0.5), (-0.5,1.5) texels added to
   `shadowSpaceCoords.xy` (times `.w`), averaged; each tap is already 2x2 bilinear. Optionally widen
   the kernel with distance (x1 near, x2 at the fade start).
2. Texel size: uniform `shadowTexelSize` = 1 / `shadow map resolution`, set in `ShadowManager`
   (`shadow.cpp`, beside the `shadowFadeStart` default at :129) when the settings apply (do not use
   `textureSize` on the shadow sampler: the WG5 prep specialises shadow sampler functions per
   texture and naga's handling of it on a depth texture is untested).
3. Define `shadowPcf` from `[Shadows] web shadow pcf taps = 1|4` (`getShadowDefines`), page
   `?shadowpcf=1|4`, default 4 on mid/high, 1 on low until s470 says otherwise.
4. Tests: `shadingpop.test.ts` (both trees carry the same block; the fade still wraps it), the
   WG5 run above (the four specialised calls translate and validate).
5. Harness: s990 OT3-956 views `ground` and `street` (`shadowpcf` in `SETTING_OF`); s1280
   `DRAWUP_HOURS=23 DRAWUP_PLACES=seyda-street` and s992's `webgl2-region-south.png` pose (the night
   rock band's stair steps); s993 (PCF must not add swim); s989 frame p50 per renderer.
- **Pass:** stair steps gone at the night pose, edges read softer at noon, swim unchanged.
- **Cost:** GPU +3 shadow fetches per shaded pixel inside the shadow range: ~0.3-0.8 ms on an iGPU
  at 1080p, ~0.1 ms discrete; no memory or download. Engine rebake + WG5 bake.

### 3. Night and moon light (P2)

Answered in `shadows-night-light-and-band.md`; its how-to carries the fix (fade the shadow
strength with the sun's/night light's diffuse luminance, horizon handling). Test with s1280
`DRAWUP_HOURS=19,23` and s992's night stills. Engine rebake.

### 4. Interiors (P3)

Nothing to do: no point-light shadows. Keep `enable indoor shadows = true`; s1280's interiors
(`balmora-mages`, `vivec-waistworks`, `arkngthand`) are the check that the one directional light
indoors does not band after steps 1-2.
