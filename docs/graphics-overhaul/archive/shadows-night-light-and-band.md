# Night shadows: what light casts them, and the black band on the Bitter Coast rock

Area: shadows / lighting. Tickets: OT3-1032, OT3-1042, OT3-1048. Priority: **P2** (night shadow
strength and the horizontal light at 20:00 and 06:00: a look call), **P1** to settle the band
with s1280 runs B and D (`lighting-dark-to-light-s1280.md`).

## The night light is the sun, on a second orbit, not the moons

Read from `openmw/apps/openmw/mwworld/weather.cpp:856-893` and
`openmw/apps/openmw/mwrender/renderingmanager.cpp:593-619`:

- At night the sun disc is hidden (`sunDisable()`), but the **same directional light keeps
  lighting and casting shadows**. Its direction is `(-400 * orbit, 75, -100)`, with `orbit` going
  from -1 to 1 across the night exactly as it does across the day. Masser and Secunda (their
  phase, position, or whether they are up) play no part: a new-moon night casts the same shadows as
  a full moon.
- Its colour is the weather's `Sun_Night_Color`. For Clear (`fsroot/openmw.cfg:261-265`):
  ambient night (32, 35, 42), sun night (59, 97, 176). So at night the directional light is about
  3.3 times the ambient (blue-heavy), against about 1.8 times by day (ambient day 137,140,160, sun
  255,252,238). In shadow only the ambient is left, so **a night shadow is relatively darker than
  a day shadow**: with the light square on, the shadowed side keeps about 23% of the lit value at
  night and about 36% by day.
- **The web sets `match sunlight to sun = true`** (`play/index.html` `[Shaders]`; upstream default
  false). With it the light's position is the sun disc's, `z = 400 - |x|`
  (`renderingmanager.cpp:608-611`), so at `orbit = +-1` the light is **horizontal**. Night starts
  at sunset time + duration (18 + 2 = 20:00) and ends at sunrise (06:00), so at 20:00 and 06:00 the
  night light lies flat on the land: every shadow is as long as the shadow map allows, and every
  sloped surface is at grazing incidence (shadow texels stretch, acne and stair-steps peak). At
  01:00 the light is straight overhead. Without the match the elevation never drops below about
  14 degrees (`-direction` has `z = 100` against a horizontal length of at most 407).
- Upstream does not fade shadows with the light's strength: `doLighting` multiplies only the
  directional diffuse and specular by `shadowing` (`files/shaders/lib/core/lighting_fragment_impl.glsl:31-32`).

**At 23:00** (s992's hour): night is 10 h long, t = 0.3, orbit = -0.4, so the light sits at
(-160, -75, 240) relative: from the west-south-west at about 54 degrees elevation.

## The black band in `webgl2-region-south.png`

`~/opentes3-work/logs/s992early-88b3e8a1-evidence/webgpu-walk/webgl2-region-south.png` (WebGL2,
88b3e8a1, cell -2,-7, pose x=-12551 y=-56900 yaw 180, 23:00 Clear, 1280x633 capture): a straight
band about 55-60 px wide runs from the left edge (y about 280) to the bottom (x about 380) across the
rock on the left, with steps of about 6-7 px on both edges. The WebGPU still at the same pose
(`webgpu-region-south.png`) shows it identically, so it is not a renderer bug.

What the pixels say (read with PIL, no data changed):
- Inside the band every pixel is (3,3,3) or (4,4,3); the rock beside it is (17,24,27) to (20,29,31).
- (3,3,3) is the darkest non-black value the output can have: the scene is RGBA8 and the post
  pass applies `pow(rgb, 1/1.2)` (`adjustments.omwfx`), so scene level 1/255 becomes 2.5 -> 3,
  and levels 1, 2 never occur. The band is **scene level 1**, almost no light at all.
- An ambient-only (shadowed) pixel of this rock should be about scene level 3-5 (output 6-10):
  with the Clear night numbers above and the lit neighbours at about scene level 15, the ambient
  share is 20-35%. The band is 3-5 times darker than a plain sun shadow should make it.
- The rock is `terrain_rock_bc_18` (Morrowind.esm CELL -2,-7: a ref 251 units east of the pose,
  i.e. on the left when facing south; `terrain_rock_bc_17` is 189 units north-east). Its
  `NiMaterialProperty` has ambient 1.0, diffuse 1.0, emissive 0 (read from the BSA), so the material
  does not zero the ambient. Its vertex colours were not read (my parse of its `NiTriShapeData`
  failed; `server/tools/scan-meshes.py` has a working reader for the next agent).
- The nearest tree, `flora_bc_tree_04`, is 690 units to the west, on the light's side at 23:00.

**Reading.** The stair-steps (constant 6-7 px, both edges) are magnified texels, and at that range
(the rock is roughly 40 units from the eye, about 13 px per unit) a high-tier shadow texel of about
0.25 units at a grazing angle is 6-7 px: so the edge looks like a shadow-map edge. But the darkness
is more than a sun shadow explains. Vertex colour does not explain it either: under the default
colour mode it multiplies the ambient and the diffuse alike (`compatibility/vertexcolors.glsl:19-31`,
used at `objects.frag:244`), so it darkens lit and shadowed rock in the same ratio, unless the dark
vertices happen to lie exactly under the band. Two candidates remain, and the pixels cannot tell
them apart: (a) a shadow falling on a part of the rock whose own vertex colour is near black (the
underside where it meets the land, which Bethesda paints dark), or (b) a gap between
`terrain_rock_bc_17` and `_18` through which black-painted land shows; (b) would have straight
triangle edges, not texel steps, which favours (a).

**How to settle it** (no new code): s1280 runs A and B at this pose (`lighting-dark-to-light-s1280.md`
gap 4). Gone with `&noshadow=1` = a shadow (then the fix is soft PCF plus a night shadow floor
below); still there = geometry or vertex colour (then a mesh fix-list entry). Also shoot it at
01:00 (light overhead): a shadow band moves or disappears, a crack does not.

## Improvements

1. **(P2) A shadow floor at night.** Keep a minimum of the directional light in shadow,
   `diffuse * max(shadowing, nightFloor)`, with `nightFloor` about 0.3 at night and 0 by day
   (a uniform the weather already has the inputs for: `mNight`). Night shadows then read as
   shade, not black, while the day stays as it is. Shader plus a uniform: 1 day, engine rebake, both
   renderers through the WG5 bake. A look call.
2. **(P2) Keep the night light off the horizon.** Either turn `match sunlight to sun` off only at
   night (the disc is hidden then, so there is nothing to match) or clamp the night light's
   elevation to 20-25 degrees. Ends the flat 20:00/06:00 light and its long, stair-stepped
   shadows. A C++ line in `RenderingManager::setSunDirection`; rebake. Look call: vanilla Morrowind
   has no shadows, so there is no reference to break.
3. **(P3) Moonlit nights.** Scale the night light by the moons' phase (`MoonModel::calculateState`
   already gives each moon's phase and alpha): darker new-moon nights, brighter full-moon nights.
   Not vanilla; only if the maintainer wants nights to vary.
4. **Soft edges** (`shadows-reach-softness.md` Improvement 2) hide the stair-steps of grazing
   texels on any surface, day or night.

**Risk:** browser none beyond any shader change; multiplayer none (render only, the peer draws
nothing; every client derives the light from its own character's clock).

## How-to

### H1 (P1) Settle the band first (no engine change)

Use `lighting-dark-to-light-s1280.md`, How-to H1-H2: the `bitter-rock` place, the `nightfall`/`late`
hours, and runs A (default) and B (`&noshadow=1`). The fixes below are worth building only if the
band is a shadow. Either way, the A-run frames at `nightfall` show the flat-light stair-steps that
H3 targets.

### H2 (P2) Night shadow floor

1. **Shader, in one place.** Edit `openmw/files/shaders/compatibility/shadows_fragment.glsl`:
   - inside `#if SHADOWS`, declare `uniform float shadowFloor;`;
   - in `unshadowedLightRatio`, before the `@limitShadowMapDistance` fade mix, add
     `shadowing = max(shadowing, shadowFloor);`.

   Every caller then gets the floor: `objects.frag:226`, `terrain.frag:89`, `groundcover.frag:82`,
   `bs/default.frag` and `water.frag`. Copy the file to `fsroot/resources/shaders/compatibility/`
   with no header. `webgpu-wgsl.test.ts` "OT3-248 ... match openmw/files" fails on any other
   difference.
2. **The uniform.**
   - Add `shadowFloor` (0) next to `maximumShadowMapDistance` and `shadowFadeStart` in
     `components/sceneutil/mwshadowtechnique.cpp:1685-1686`, with a setter
     `MWShadowTechnique::setShadowFloor(float)`.
   - Forward it through `SceneUtil::ShadowManager::setShadowFloor` in `components/sceneutil/shadow.cpp`.
   - Add a 0 default in `ShadowManager::disableShadowsForStateSet` (`shadow.cpp:124-129`, beside the
     fake fade uniforms).
3. **The driver.**
   - In `apps/openmw/mwworld/weather.cpp`, after the sun block (`:892-893`), call
     `mRendering.setShadowFloor(mResult.mNightFade * Settings::shadows().mNightShadowFloor)`.
     `mNightFade` is 0 by day, 1 at night and ramps with the stars, so there is no step at 20:00.
   - Add `RenderingManager::setShadowFloor`, which forwards to `mShadowManager`. Force it to 0 in
     interiors, in the `enableIndoorMode` branch at `renderingmanager.cpp:685-687`.
4. **The setting.**
   - In `components/settings/categories/shadows.hpp`, add
     `SettingValue<float> mNightShadowFloor{ mIndex, "Shadows", "night shadow floor", makeClampSanitizerFloat(0, 1) }`.
   - In `openmw/files/settings-default.cfg` `[Shadows]`, add `night shadow floor = 0.0`, which keeps
     the upstream look.
   - In `play/index.html` `[Shadows]` (`:3110-3113`), write
     `'night shadow floor = ' + ((/[?&]nightfloor=([0-9.]+)/.exec(location.search)||[])[1] || '0.3') + '\n'`.
     `?nightfloor=0` gives the A/B baseline.
5. **WebGPU mirror.**
   - Run `bash wasm-build/webgpu/fetch-shader-tools.sh && node wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs`,
     which regenerates `wasm-build/webgpu/wgsl/out`. The `.reflect` sidecars must list `shadowFloor`.
   - The bridge resolves uniforms by name from the OSG state (`wgpu_scene.cpp` `inputs.uniform`), so
     no bridge code changes.
   - Then run `ci/capped.sh 4 -- npx tsx --test test/webgpu-wgsl.test.ts test/omwfxreserved.test.ts`.
6. **Tests.**
   - In `wasm-build/look-ab.mjs`, add `SETTING_OF.nightfloor = ['Shadows', 'night shadow floor', String]`.
     `lookab.test.ts` "variants through the page" (`:220`) then proves the key reaches `settings.cfg`.
   - Add a `TICKETS` entry, `hour: 23`, views `street` and `ground`, with variants `high-nightfloor0`
     (`{ nightfloor: 0 }`) and `high-base`, and the same pair on mid. The ticket count in the
     `look-ab plan` test (`:58`) goes up by one.
   - Run s990 with `MEASURE_LOOK_TICKETS=<id>`, then s1280 at `bitter-rock` and `seyda-street`,
     `DRAWUP_HOURS=nightfall,night`, with `DRAWUP_QUERY=&nightfloor=0` against the default.
   - Pass:
     - at 23:00 the shadowed ground in `ground` reads about output level 10-14, against 6-10 with
       the floor at 0;
     - the lit side is unchanged (diffShare outside the shadow under 1%);
     - a noon control (`MEASURE_LOOK_HOUR=12`) has ssim >= 0.99 against base, because the floor is
       0 by day. Any difference by day is a bug.
     - no new `pop` or `flip` findings in s1280.
7. **Cost.**
   - One `max()` per fragment on every tier: no measurable frame time, no memory, no download.
   - Engine rebake (shader, C++ and `defaults.bin`) and a WG5 bake.
   - No peer rebuild needed: the peer draws nothing, and it picks the change up at its next build.

### H3 (P2) Keep the night light off the horizon

1. In `apps/openmw/mwrender/renderingmanager.cpp` `setSunDirection` (`:603-620`), build `sunlightPos`
   from `position` as today. When `mNight && minElev > 0`, raise `sunlightPos.z()` to at least
   `tan(minElev) * hypot(x, y)`. Leave `mSky->setSunDirection` and `setSunPos` (the post sun) alone.
   The disc is hidden at night (`weather.cpp:857`), so the light no longer matching it is not visible.
2. In `weather.cpp:892-893`, call `mRendering.setNight(isNight)` **before** `setSunDirection`.
   Today `setSunDirection` reads the previous frame's `mNight`, so it is one frame stale at 20:00 and 06:00.
3. Add the setting `[Shadows] night light min elevation = 0` (degrees, where 0 is upstream) to
   `shadows.hpp` and `settings-default.cfg`. The page writes 22, with `?nightelev=N` (QA) next to
   `nightfloor`, and look-ab gets the matching `SETTING_OF.nightelev`.
4. Test:
   - s990 at `hour: 20` (nightfall) on `ground` and `street`, `nightelev: 0` against the default.
     Shadows should be visibly shorter, with fewer stair-steps.
   - s993 with a `high-nightelev0` variant in `shadow-swim.mjs` at `MEASURE_SWIM_HOUR=20`. Pass: the
     turn-step changed share in the ground mask is no higher than with `nightelev: 0`.
   - s1280 `DRAWUP_HOURS=nightfall`. Pass: fewer `seam` and `pop` findings on the turns than with
     `&nightelev=0`.
5. Cost: zero per frame on every tier. It needs an engine rebake and no WG5 bake, because no shader
   changes.

### H4 (P3) Moonlit nights

`weather.cpp:909-910` already computes each moon's `MoonState` (`calculateState`, `:410`: phase and
`mMoonAlpha`). Where the night sun colour is set (`setSunColour`), scale it by
`mix(0.6, 1.0, max over the moons of alpha x phase fullness)` behind a setting
`[Weather] moonlit nights = false`. Check it with s990 `hour: 23` on two dates (via the `rest:` hook)
at new and full moon. It costs nothing per frame, needs an engine rebake, and is a look call (not vanilla).

### H5 Soft edges

See `shadows-reach-softness.md`, Improvement 2. It goes with H2 and H3 in the same bake.
