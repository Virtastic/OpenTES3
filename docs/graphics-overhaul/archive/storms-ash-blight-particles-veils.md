# Ash and blight storms: a puff cloud glued to the camera (OT3-1065, pass 22)

**Priority: P2.** Realism track, related to `fog-exterior-aerial-weather.md` (E2: the storm's fog shape),
`weather-overcast-light-cloud-shadows.md` (O1/O2: no hard shadows and no shadow pass in a sunless storm),
`rain-storm-wet-world-lightning.md` (R2 lamp-lit particles, R5 GPU particles), OT3-1148 (weather particle occlusion).
Notes only. Measured on `ashcloud.nif`, `blightcloud.nif` and their textures in `Morrowind.bsa`, the `REGN` records of
the three masters and the weather table in `fsroot/openmw.cfg` (read-only, scratch readers not in the repo), and by a
code read.

## What happens today

**Where and how often.** Ashstorm is 30% of the weather in the Ashlands (Ald'ruhn, Maar Gan, Ghostgate's west) and 20%
in Molag Amur; Blight is 100% of Red Mountain's weather until the main quest changes it. Over all 1,549 exterior cells
that is 4.7% Ashstorm and 2.4% Blight, but it is the weather of two of the game's towns a third of the time, and of
the endgame approach all of the time.

**What draws the storm.** Three things, all from vanilla data:

1. **The fog** (`Land_Fog_Day_Depth` 1.1, fog colour 124,73,58 Ashstorm, 128,19,19 Blight). With E2 it starts at the
   eye and ends at 2,458 units; today it is a wall at 1,229-2,458 (`fog-exterior-aerial-weather.md`).
2. **The sky.** The cloud layers `tx_sky_ashstorm` and `tx_sky_blight` are fully opaque (alpha 255 on every texel) and
   `Glare_View` is 0, which sets the sun disc's alpha to 0 (`sky.cpp:849`, `Sun::adjustTransparency`). No sun at all.
3. **The particle mesh** (`[Models] weatherashcloud = meshes/ashcloud.nif`, `blightcloud.nif`), the only thing that
   moves. Read from the NIFs:

| system | emitters | at (camera-relative units) | max alive | size | speed (units/s) | life (s) | texture |
|---|---|---|---|---|---|---|---|
| dust puffs, inner pair | 2 | x ±200, 547 upwind, 116 above the eye | 12 each | **400** | 375 ±25% | 2.67 | `tx_ash_cloud` / `tx_blight_cloud`, 128 px DXT3 |
| dust puffs, middle pair | 2 | x ±712, 675 upwind | 12 each | 400 | 225 | 3.33 | same |
| dust puffs, outer pair | 2 | x ±1,224, 675 upwind | 12 each | 400 | 75 | 4.0 | same |
| "Blizzard" flakes | 1 plane, 1,024 x 1,024 | 1,013 upwind, 1,394 above | **100** | 4.5 | 900 down | 2.0 | `tx_ash_flake`, 16 px, black |

- The puffs are emitted downwind (the emitters' local Z is turned to +Y), ±30 degrees of spread, with a wind force of
  168.75 along +Y and +Z. The node is turned so +Y points away from Red Mountain (`calculateStormDirection`,
  `weather.cpp:48`). `NiParticleGrowFade` is grow 0, fade 0.4 s: a puff **appears at full size**.
- The puff texture is faint: mean alpha 0.077, peak 0.33, 69% of texels above 8/255, colour 105,81,59 (ash) and
  104,67,59 (blight). Ash's material carries an emissive of 0.22,0.14,0; blight's none.
- The flakes are 100 black specks spread over a 1,024 x 1,024 x 1,800-unit column: near the eye there are almost none.

**The problems, from the code.**

- **P1. The whole storm moves with the player.** The particle node hangs under the sky's `CameraRelativeTransform`
  (`sky.cpp:267`, `:713-716`), and the NIF's particle nodes carry the local-space flag (`0x80`, so
  `RELATIVE_RF`, `nifloader.cpp:1416`). Walking or riding through an ashstorm, the puffs do not stream past: they keep
  their place around the eye and move only by their own speed. A player running downwind at 300 units/s sees the
  ash fly ahead at full speed, as if they stood still. Rain and snow do not have this: they get the
  `WrapAroundOperator`, which moves each particle back by the camera's travel (`sky.cpp:63-98`), but it is only
  added when `occlusionEnabledForEffect` (rain or snow, `sky.cpp:731`).
- **P2. Puffs pop.** With grow 0 and a constant alpha (`WeatherAlphaOperator` sets the same alpha on every particle,
  `sky.cpp:111-129`), a 400-unit puff appears whole, 550-675 units upwind: plainly visible when facing into the
  storm, which is where a player walking to Ald'ruhn looks.
- **P3. The storm has no depth.** A Monte Carlo of the 72 puffs at steady state (uniform ages, the NIF's speeds and
  spread; 1080p, vertical FOV 60) gives 2.3-4.3 overlapping screen layers (p95 4-6) of puffs, half of them closer
  than 400 units and as big as the screen. That is a uniform veil of 17-29% at the eye, and nothing between 1,500 units
  and the fog: the real look of an ash or dust storm (rolling curtains at mid distance, the far land coming and going)
  is not there. The fog is flat in colour and density.
- **P4. No grit.** The one near-field system is 100 black specks: an ash storm in life is felt through the grit
  streaking past the eye, and here there is none.
- **P5. Ash under roofs.** No occlusion for the storm systems (`occlusionEnabledForEffect` is false), so flakes and
  puffs fall under Ald'ruhn's walkways and the Redoran shells' overhangs. Small, since the flakes are few.
- **P6. Ash puffs glow at night.** `simpleLighting` gives the puffs the sun and the ambient but no lamps; ash's
  emissive 0.22,0.14,0 stays at night. At 23:00 the puffs come out about 0.14,0.09,0.035 against a fog of
  0.08,0.08,0.09: orange-brown blobs, about 1.5x brighter than the night around them, and unlit by Ald'ruhn's lanterns.

## Improvements

- **AS1: anchor the puffs to the world (all tiers).** Add the camera-travel compensation to the storm systems too:
  for `weatherashcloud` and `weatherblightcloud`, add a `WorldAnchorOperator` (the `WrapAroundOperator` with no wrap:
  `p = toLocal(toWorld(p) - cameraDelta)`). The emitters keep following the eye, so the storm is always around the
  player, but each puff, once emitted, stays in the air it was born in. Running into the storm, the ash now comes at
  you faster; running with it, it drifts alongside. No GPU cost; 72 particles of CPU work (under 0.01 ms). Keep the
  wind direction as it is (away from Red Mountain).
  **As written on 2026-12-25 (OT3-1272, `?ashstream=1`, off, not run):** held in the world and no more, the storm falls behind a runner:
  a puff lives 2.7 to 4 seconds, and with the wind at the back none would be ahead. So a new puff starts farther along the
  player's way, by an even share of what they walk while it lives, and swells in over half a second (only while they move).
- **AS2: fade the puffs in and out (all tiers).** Replace `WeatherAlphaOperator`'s constant for these systems with
  `alpha = precipAlpha x smoothstep(0, 0.5, age) x smoothstep(0, 0.6, life - age)`, so a puff swells into view and
  thins away instead of popping. The NIF's size fade stays. Costs nothing.
- **AS3: grit streaks (mid and high).** A GPU-only near field, built as `rain-storm-wet-world-lightning.md` R5: one
  static vertex buffer of N thin quads with a random seed each, animated entirely in the vertex shader from a time
  uniform, the storm direction and the wind speed, each wrapped in a 1,200 x 1,200 x 600-unit box around the eye
  (world-anchored by the same camera offset), stretched along their velocity by one frame's travel (motion streaks),
  coloured by the fog colour x 0.6 and lit by the sun colour and ambient. N = 600 on mid, 1,500 on high; low keeps the
  vanilla flakes. Fade the streaks within 60 units of the eye (no smears on the lens) and with distance. This is the
  thing that makes the storm feel like weather on the skin. One draw.
  **As written on 2026-12-25 (OT3-1291, `?grit=1`, off, not run):** not on the GPU but as a second rain that flies sideways: `osgParticle` with
  the rain's state, so its shader is baked already, and the game's own flake as its picture, black, not a colour of ours. 600 on
  medium, 1,200 on high. It costs the CPU what as many drops do (estimate: 0.1 to 0.15 ms and 0.2 to 0.3 ms), only in these storms.
- **AS4: ash veils at mid distance (mid and high).** In the storm weathers only (weighted by the transition), modulate
  the fog density along each view ray by a scrolling, tiling noise: a 128 x 128 x 32 (or 2D, two octaves) noise
  texture generated at startup by us, advected along the storm direction at the wind speed. A post pass (an `.omwfx`
  technique reading the scene depth) marches 4 (mid) or 8 (high) samples between 300 units and the fog end, sums the
  noise into an extra optical depth, and blends the fog colour over the scene by it. The far land then comes and goes
  behind rolling curtains, the near field stays clear enough to walk; the mean visibility stays E2's. Low: off (E2's
  fog alone). The noise's contrast is the one knob, judged on frames (start at ±35% of the storm's optical depth).
- **AS5: shelter (mid and high).** When OT3-1148's occlusion is on, enable it for the flake and grit systems (not the
  puffs: they are soft particles 400 units wide, and a height test would cut them in half). Under a roof, the grit
  stops; the puffs still drift by the edge of a walkway, softened by the soft-particle depth fade that is already on.
- **AS6: puffs by night (all tiers).** Scale ash's puff emissive by the daylight (`0.3 + 0.7 x sunlight factor`), so
  at night they sit at the fog's brightness instead of glowing orange; and give them `rainPointLighting` (R2's flag:
  the light loop in the vertex shader, 72 quads), so Ald'ruhn's lanterns light the ash that blows past them.
- **AS7 (maintainer's call, default off): a dim sun disc through the ash.** In life a thin spell of volcanic ash shows
  the sun as a sharp, dull red disc. Morrowind never shows it. If wanted: the disc at alpha 0.15-0.25 x
  `(1 - veil at the sun's direction)`, coloured `Sun_Day_Color x fog colour`, no glare or flash. Not on by default: it
  changes the storms' character.

**What stays Morrowind's.** The fog and sky colours, the opaque storm sky, the puff textures and their count, the
wind away from Red Mountain, the sounds, and the NPCs covering their faces (`isInStorm`). AS1, AS2 and AS6 change
nothing a player would call a new look; AS3 and AS4 add the depth and the grit the vanilla mesh cannot.

## HOW-TO

**Files.** `openmw/apps/openmw/mwrender/sky.{hpp,cpp}` (AS1, AS2, AS5, AS6; AS3's node), a new
`openmw/files/shaders/compatibility/stormgrit.{vert,frag}` (AS3), a new `openmw/files/data/shaders/stormveil.omwfx`
and its copy under `fsroot/` (AS4; the post-process chain, through `server/test/fxlexer.test.ts`),
`openmw/apps/openmw/mwrender/renderingmanager.cpp` (uniforms), `wasm-build/webgpu/permutations.mjs` (AS3's shader,
AS6's define), `play/index.html` (tier switches), `wasm-build/mp-scenarios/s1280-visual-drawup.mjs` (the test).

1. **AS1** (`sky.cpp`, the particle-effect setup at `:728-751`): split `WrapAroundOperator` into a base that subtracts
   the camera delta and an optional wrap (`std::optional<osg::Vec3> wrapRange`). For
   `mCurrentParticleEffect == weatherashcloud || == weatherblightcloud`, add it with no wrap. Reset the previous camera
   position when the effect is created and on a teleport (`SkyManager::setEnabled`, cell change), so a teleport does
   not fling the puffs 50,000 units.
2. **AS2** (`sky.cpp`): a `StormAlphaOperator(float& alpha)` whose `operate(p, dt)` sets
   `p->setAlphaRange({a, a})` with `a = alpha * smoothstep(0, 0.5, p->getAge()) * smoothstep(0, 0.6,
   p->getLifeTime() - p->getAge())`; used in place of `WeatherAlphaOperator` for the two storm effects.
3. **AS6** (`sky.cpp`): after `getInstance`, find the puffs' `osg::Material` (a `FindByClassVisitor` on the state
   sets) and keep a pointer; each `SkyManager::setWeather`, set its emission to the NIF's value x
   `(0.3 + 0.7 * weather.mSunColor luma / Sun_Day luma)`, clamped to 1. Set `ps->setUserValue("rainPointLighting",
   true)` beside `simpleLighting` (the flag R2 adds to `lighting_vertex_impl.glsl`).
4. **AS3** (`sky.cpp` + `stormgrit.*`): a `osg::Geometry` with N x 4 vertices (a seed per vertex in a float
   attribute, no positions), drawn as quads (two triangles each) under the sky node in the transparent bin, depth
   test on, depth write off, blend `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`. Uniforms: `stormTime`, `stormDir` (world),
   `windSpeed` (the weather's), `eyeOffset` (the camera's world position modulo the box, for the anchoring),
   `gritColor` (fog colour x 0.6), `gritAlpha` (`mPrecipitationAlpha` x the storm weight). The vertex shader: position
   = `fract(hash3(seed) + stormDir * windSpeed * 600 * stormTime / box - eyeOffset / box) * box - box / 2`, the quad
   stretched along the velocity by `speed / 60` and 1.5 units wide, facing the camera. Shown only while the storm's
   particle effect is current; N from `[Shaders] storm grit count` (page: 0 low, 600 mid, 1,500 high).
5. **AS4** (`stormveil.omwfx`): one pass, `uniform float stormWeight` (from `renderingmanager.cpp`: the current or next
   weather's storm share, x the transition), `stormDir`, `stormTime`, `fogColor`, `fogEnd`, and a 2D noise texture of
   256 x 256, two octaves, tiling, generated at startup in C++ (`Resource::ImageManager` from a seeded hash: no file,
   no licence). Per pixel: the view ray to the depth's world position, 4 or 8 steps from 300 units to
   `min(depth, fogEnd)`, `tau += noise(pos.xy / 4096 - stormDir.xy * stormTime * windSpeed / 4096) * step`, then
   `color = mix(color, fogColor, (1 - exp(-k * tau)) * stormWeight)`. The pass is skipped (`omw.enabled` false, or
   `stormWeight == 0`) outside the storms, so it costs nothing on 93% of the land.
6. **AS5**: once OT3-1148 lands, set `particleOcclusion` on the flake system and on AS3's geometry (`sky.cpp:755`'s
   condition, extended); the occluder's range is AS3's box.
7. **Page switches** (`play/index.html`): `?stormfix=0` (AS1, AS2, AS6 off), `?grit=0`, `?veil=0`, and the counts per
   tier in the TIER table (`grit: 0 / 600 / 1500`, `veil: 0 / 4 / 8`).
8. **WebGPU**: `stormgrit` and the `rainPointLighting` define go into the WG5 corpus (`permutations.mjs`); the
   `.omwfx` pass goes through the same post chain as `edgeaa`.
9. **Test.**
   - s1280 needs the `DRAWUP_WEATHER` env (`weather-overcast-light-cloud-shadows.md` step 8) with 6 (Ashstorm) and
     7 (Blight), and two poses: `aldruhn-street` (Ald'ruhn, facing south-west into the wind, noon and 23:00) and
     `redmtn-north` (computed in pass 14, Blight, noon).
   - AS1: a walk leg of 5 s at run speed into the wind, frames every 0.5 s, with and without `?stormfix=0`; on the
     change, the puff blobs' screen motion grows by the run speed (track the three brightest blobs between frames);
     without it, it does not.
   - AS2: 60 frames at 10 fps facing into the wind: the largest frame-to-frame jump in the mean luma of the upper
     third falls by at least half against `?stormfix=0` (the pops).
   - AS3/AS4: stills at the same poses with `?grit=0&veil=0` and with both: the far third of the frame (land beyond
     1,500 units) varies in luma over 20 s with the veil (std dev of the region's mean over 10 frames above 2 levels),
     and does not without.
   - AS6: the 23:00 frame: the puffs' mean luma within 1.2x of the fog's (today about 1.5x), and a lantern pose shows
     lit ash.
   - Budget: s989 `MEASURE_AB_QUERY` in Ashstorm at `aldruhn-street`, `?grit=0&veil=0` against on: the frame and
     `gpuMs` delta, in the budget note's column.
10. **Cost per tier** (reference iGPU, 1080p; only while a storm is on).
    - All tiers: AS1, AS2, AS6 cost under 0.01 ms of CPU; the vanilla puffs' own cost stays (3-4 screen layers of
      soft blended quads: about 0.3-0.5 ms of fill, measured by the A/B above).
    - Low: nothing else.
    - Mid: AS3 600 streaks (one draw, thin quads, about 0.05-0.1 ms); AS4 4 steps, one noise fetch each at full
      resolution, about 0.3-0.4 ms; AS5 rides on OT3-1148's occluder.
    - High: AS3 1,500 streaks (about 0.1-0.2 ms); AS4 8 steps, about 0.6-0.8 ms (or 8 steps at half resolution with a
      depth-aware upsample, about 0.3 ms: decide on the A/B).
    - The storms are all `Glare_View` 0, so O2 (`weather-overcast-light-cloud-shadows.md`) drops the shadow pass in
      exactly these hours: AS3 and AS4 are paid for out of that saving.
    - Memory: 256 KB for the noise, N x 4 floats for the grit.
    - Licences: none. Our own code, our own generated noise, the player's own NIFs and textures.
11. **Order.** AS1, AS2 and AS6 are small sky.cpp changes for bake E (free realism) in
    `order-of-work-top10-realism.md`; AS3 follows R5 (the same GPU-particle code); AS4 needs E2 first (so the veil
    modulates the right fog), then goes into bake F (mid). AS7 only on the maintainer's word.
