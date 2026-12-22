# Fog, view distance and the vista edge

Area: lighting/sky. Tickets: OT3-958 (fog reference 24576), OT3-917 (fog per tier, clipped to the
view distance), OT3-212/978/986 (dynamic view distance), OT3-1008 (vdpin). Priority: **P2**
(distant-land haze colour and an aerial-perspective tint), **P3** (anything else: the current
setup is sound).

## Current state

- **View distance** by tier: 8192 / 12288 / 16384 units (low/mid/high; `?vd=N`), `distant terrain
  = true` (the quadtree land to the view distance), `small feature culling pixel size = 3`.
  Upstream's default viewing distance is 7168 with distant terrain off.
- **Dynamic view distance** (`openmw/files/data/scripts/mp/viewdistctl.lua`): the tier's distance
  is the ceiling, the floor is max(4096, ceiling/2); it steps down only when the trimmed-mean frame
  time is over 22 ms (20 ms target + 10%, OT3-978) and climbs back with a learned cost per step.
- **Fog:** `radial fog = true`; `use distant fog = true`, `distant land fog start/end` = 18432 /
  24576 for every tier (OT3-958, the middle of the web's old 16384 and upstream's 40960); the engine
  clips the pair to the live view distance (`openmw/apps/openmw/mwrender/webfog.hpp`,
  `fogmanager.cpp`) so the vista edge always ends in fog; each weather scales it (Foggy ends at 3441
  units, ~48 m; Ashstorm 2458; Blight 1966; Blizzard 1180). `sky blending = true`, start 0.9.
- **Look:** Clear at noon reads as a light haze over the last quarter of the vista
  (`~/opentes3-work/logs/wg-1d7e11cf-evidence/s989/seyda-neen/webgl2-coast.png`): the far
  shore fades toward the sky colour, as in vanilla with a longer reach. Settled and tested
  (`server/test/webgfxsettings.test.ts`).

## Improvement 1 (P2): aerial perspective, not just fog

Fog today is one colour (the weather's fog colour) blended by distance. Distant land in Morrowind's
skies reads better with a slight shift toward the *sky's horizon colour* and a loss of saturation
before full fog (the far Ascadian Isles hills turn blue-grey, the Ashlands brown). A two-term fog in
`fog.glsl` (a desaturation and a horizon-tint term over the 0.5-0.75 range of the vista, then the
existing fog) gives depth to the 16384-unit vista the web draws and upstream does not. Purely shader,
both renderers via the WG5 bake. **Cost:** 2-3 days + s990 A/B per weather. Frame time: negligible.
**Risk:** look only (maintainer's call). **Needs:** engine rebake. **Licence:** none.

## Improvement 2 (P3): longer vistas on strong clients

Upstream players run 40960+ with object paging; the web's 16384 ceiling is set by CPU (draw calls)
and memory (the streamed land and paging chunks). Once the draw-call work in
`perf-cpu-draw-calls.md` lands, a "very high" tier (24576, fog end unchanged at the reference) could
show Red Mountain from Balmora. Gate it on the dynamic controller and memory (`perf-memory.md`).

## Do not change

The fog reference is decided (OT3-958); the dynamic controller's band is decided (OT3-978). Keep
both unless an A/B shows a reason.

## How-to

Shader edits go into **both** trees (`openmw/files/shaders/...` and the copy the engine loads,
`fsroot/resources/shaders/...`), with a `WASM_ADAPTATIONS.md` line. A new setting goes into
`openmw/files/settings-default.cfg` and `openmw/components/settings/categories/fog.hpp`, or
`server/test/webgfxsettings.test.ts` fails.

### 1. Aerial perspective (P2)

1. Setting `[Fog] web aerial perspective = 0.0` (0..1, 0 = off) in `settings-default.cfg` +
   `FogCategory` (`categories/fog.hpp`). Page (`play/index.html` `[Fog]` block, ~3080-3109): write
   it inside the `modernfog` branch, value from `?aerial=F` (QA), default 0 until the A/B decides.
2. Define: `openmw/apps/openmw/mwrender/renderingmanager.cpp:249-251`, next to `radialFog` /
   `skyBlending`: `globalDefines["aerialPerspective"] = (mSkyBlending && setting > 0) ? "1" : "0"`;
   add `{ "aerialPerspective", "0" }` to `getDefaultDefines` (`components/shader/shadermanager.cpp:1208`).
3. Uniform `aerialStrength` on the scene root stateset: written in
   `RenderingManager::configureFog` -- 0 in the interior overload (:740), the setting scaled down
   for thick weathers in the exterior overload (:745, e.g. `x (1 - fogDepth)`: Foggy and Ashstorm
   are already fog). `localmap.cpp:916` and `characterpreview.cpp:273` add it at 0 beside their
   `far` / `skyBlendingStart`.
4. `compatibility/fog.glsl` `applyFogAtDist`, non-additive branch, before the fog mix:
   `#if @aerialPerspective`, `a = smoothstep(0.5*far, 0.75*far, dist) * aerialStrength`; move the
   colour toward a 50/50 mix of its own luminance (desaturation) and `sampleSkyColor(gl_FragCoord.xy
   / screenRes)` (the horizon colour the sky RTT already holds, `lib/core/fragment.glsl:42`) by
   `a * 0.35`. No new texture or sampler: the sky RTT is bound whenever `@skyBlending` is.
   Every caller (objects, terrain, groundcover, water, bs/default) gets it through the include.
5. WebGPU: `GLOBAL_DEFINES` in `wasm-build/webgpu/permutations.mjs` (:58) gets
   `aerialPerspective: '1'` once the page writes a non-zero default (keep the two equal, as
   `shadingpop.test.ts` does for max lights); `bash wasm-build/webgpu/fetch-shader-tools.sh`
   (once), `node wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs`
   (regenerates the gitignored `wgsl/out`); `aerialStrength` lands in the fragment block, no
   layout change.
6. Unit tests (`server/`, `ci/capped.sh 4 -- npx tsx --test ...`): `webgfxsettings.test.ts` (the
   key per tier, `?aerial=` overrides only it, `?modernfog=0` writes neither), a text test that
   both trees' `fog.glsl` carry the same block, `omwfxreserved.test.ts`, `webgpu-wgsl.test.ts`.
7. Harness:
   - s990: add `aerial: ['Fog','web aerial perspective', String]` to `SETTING_OF` and a `TICKETS`
     entry, weather clear, views `inland`, `hill-coast`, `hill-isles`, variants `high-base`,
     `high-aerial03 {aerial:0.3}`, `high-aerial06 {aerial:0.6}`; once more with
     `MEASURE_LOOK_HOUR=19` (dusk: the sky colour is warm, the tint must follow it).
     `MEASURE_ON=1 MEASURE_LOOK_TICKETS=<id> SCENARIOS="s990"`.
   - s989 `MEASURE_AB_QUERY=aerial=0.3`: WebGPU parity at Seyda Neen, Balmora, Vivec.
   - s1280 `DRAWUP_HOURS=12,19 DRAWUP_PLACES=isles-fields,ghostgate` (with the `DRAWUP_QUERY` knob
     proposed in `lighting-dark-to-light-s1280.md`): no new `far-pumping` findings while turning.
- **Pass:** the far hills shift toward the horizon colour with no visible band at 0.5 of the vista
  (s990 sheets, maintainer's look call); s989 parity holds; no far-band findings added.
- **Cost:** all tiers: one smoothstep, one mix, one texture fetch already in cache, only on
  fragments past half the view distance (< 0.1 ms on an iGPU at 1080p); memory and download none.
  Engine rebake (shaders are in `openmw.data`); WG5 bake for WebGPU.

### 2. A "very high" view distance (P3)

After `perf-cpu-draw-calls.md` lands: `play/index.html` `TIER` table (~2982) gets
`veryhigh: { vd: '24576', minSize: '0.005', shadowRes/shadowDist as high, lru: 256 }`, reachable by
`?tier=veryhigh` (extend the `?tier=` regex at ~2974 and `s1280`'s `DRAWUP_TIER` / s742's
`MEASURE_TIER` checks) and automatically only for a discrete GPU token (`perf-low-tier-laptops.md`
Improvement 2) with `deviceMemory >= 8`. Fog stays at the 24576 reference. `viewdistctl.lua`
`floorOf` keeps max(4096, ceiling/2) = 12288. Test: `webgfxsettings.test.ts` (fog still ends at the
view distance on the new tier), s742 `MEASURE_TIER=veryhigh` (tab memory: must end its tour within
the s742 bound), s850 travel p95, s989 frame p50 at Balmora on the Arc against high. **Cost:**
CPU +30-60% draws at the vista, memory +100-200 MB of paging chunks and land (s742 decides),
download +the far cells' streamed data. Page only; no rebake.
