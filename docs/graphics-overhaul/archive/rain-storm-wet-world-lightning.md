# Rain and thunderstorms: rain only within 4 m, lamps that do not light it, a dry world, a white-out flash (OT3-1065, pass 21)

**Priority: P2.** Realism track, related to OT3-1148 (weather particle occlusion), `materials-pbr-lite.md` (its
wetness uniform, step 4), OT3-1153 (water SSR), OT3-1110 (RGBA16F and the tone curve), OT3-1109 (eye adaptation),
`weather-overcast-light-cloud-shadows.md` (O1: the overcast light) and `fog-exterior-aerial-weather.md`. Notes only.
Measured on the engine code, the weather table in `fsroot/openmw.cfg` and the retail masters (read-only), with
scratch readers that are not in the repo.

## How often it rains, and where

`REGN WEAT` chances, weighted by each region's exterior cells: Rain 5.4% and Thunderstorm 5.4% of the weather time,
**11% in all**. But it rains where players are: **20%** in the Bitter Coast (Seyda Neen, the start), the West Gash
(Balmora), Sheogorad and the Grazelands; 10% in Azura's Coast and the Ascadian Isles (Vivec, Ebonheart); never in the
Ashlands, Molag Amur, Red Mountain or on Solstheim (snow there). One hour in five at the start of the game is wet.

## What rain is today

- **The drops exist only in a box around the camera.** `SkyManager::createRain` (`openmw/apps/openmw/mwrender/sky.cpp:393-480`)
  makes one particle system: a `BoxPlacer` of `Rain_Diameter` 600 x 600 units by `(Height_Min + Height_Max) / 2` = 450,
  wrapped around the camera by `WrapAroundOperator`. **No raindrop is ever drawn farther than 300 units (about 4 m)
  from the camera.** Rain emits `Max_Raindrops / Entrance_Speed x 20` drops a second, 1,286 (Rain) and 2,600
  (Thunderstorm), each living one second: about that many quads on screen. Each is 5-15 units tall and a tenth of that
  wide (`setSizeRange(5, 15)`, align vectors `(0.1, 0, 0)`, `(0, 0, -1)`), falls at `Weather_Precip_Gravity` 575
  units a second, slants with the wind (`sky.cpp:628`), and is drawn at alpha 0.6 (`WeatherAlphaOperator`).
  - So across a valley, at a hillside 2,000 units away, or down a Balmora street, there is no rain at all, only the
    weather's grey fog. Heavy rain in the real world reads mostly as **sheets and streaks at distance** that veil the
    far scene, more than as drops by the face.
- **Lamps do not light the rain.** The rain is `simpleLighting` (`sky.cpp:473`), and `pointLighting` returns at once
  for it (`lib/core/lighting_vertex_impl.glsl:36-38`). The drops get the ambient and the sun, both dim in rain (Rain
  night ambient 50, 55, 67). At night in Balmora's or Seyda Neen's streets the rain is nearly invisible, even beside a
  lantern, where real rain shows best.
- **Rain falls through roofs.** `weather particle occlusion` is the engine default, `false`
  (`settings-default.cfg:535`); the page does not set it. OT3-1014 fixed the occlusion's depth map; OT3-1148 (Backlog)
  turns it on. Its map is 256 x 256 over the same 600-unit box (2.3 units a texel), so it covers what is drawn.
- **Nothing gets wet.** Rain changes no surface: no darkening, no sheen, no puddles, no splashes on the ground.
  `materials-pbr-lite.md` (step 4) proposes a `wetness` uniform on up-facing stone, terrain, wood and cloth. It has no
  notion of shelter: the floor under Balmora's awnings, the walkways inside Vivec's cantons and the ground under a
  tree would get as wet as an open road.
- **Water reacts, the land does not.** The water shader has rain rings (`lib/water/rain_ripples.glsl`, `rainCombined`,
  driven by `rainIntensity`; the page sets `rain ripple detail = 2`, `play/index.html:3072`). That code is ours (GPL-3.0,
  in-tree) and works on any flat surface.

**Where puddles could be.** Over the 2.84 M land vertices above water in `Morrowind.esm` (`VHGT`, `VTEX` and `LTEX`
read):

| land | vertices | slope under 3 degrees | under 6 | under 10 |
|---|---|---|---|---|
| all | 2,844,687 | 2.7% | 6.8% | 13.4% |
| road and cobble textures (`tx_*road*`, `*cobble*`) | 93,422 | **11.2%** | **24.9%** | 42.2% |
| mud and muck (`tx_bc_mud`, `tx_bc_muck_01`, `tx_ai_mudflats_01`) | 18,687 | 1.2% | 4.8% | 11.7% |

- Morrowind's land is steep: only 7% of it is under 6 degrees. Roads are the flat land: a quarter of road vertices.
- Hollows cannot be found from the heights: they are stored in steps of 8 units every 128, and only 0.3% of the
  vertices are a flat local minimum. Puddles therefore come from the road texture, the slope and a noise mask, not
  from the terrain's shape. Mud and muck lie on banks (under 5% flat): they get wet, not pooled.
- Town streets in Vivec, Mournhold and parts of Balmora are statics, not land: they take the same rule through the
  material class (`materials-pbr-lite.md`'s texture-name table: cobble and paving classes).

## Thunderstorms today

`Weather::calculateThunder` and `lightningAndThunder` (`openmw/apps/openmw/mwworld/weather.cpp:234-288`), with
`Thunder_Frequency` 0.4, `Thunder_Threshold` 0.6 and `Flash_Decrement` 4:

- A strike rolls `0.4 x 10 / 60` = 0.067 a second: **one every 15 s** on average once the storm is fully in.
- Each strike picks a distance 0-3 with equal odds (`rollDice(4)`), plays `Thunder0`-`Thunder3` at once (no
  light-to-sound delay), and adds `1 - 0.25 x distance` (1.0, 0.75, 0.5 or 0.25) to a flash that decays 4 units a
  second: **one flat pulse of 0.06-0.25 s**, no flicker, no restrike.
- The flash is added equally to the **fog colour, the ambient and the sun colour** (`weather.cpp:1263-1267`), in
  pure white. So:
  - the lightning lights the land **from the sun's direction** (at night, the night light's), through the shadow map:
    a bright flash with every tree's shadow on the side away from the hidden sun;
  - the clouds take the fog colour (`sky.cpp:818-826`) and brighten, and the upper sky (`mSkyColor`) does not;
  - at night (Thunderstorm night ambient 49, 51, 54, luma 0.20) the closest strike adds 1.0 to ambient and sun alike:
    for a quarter second the land is brighter than a Clear noon, clipped to white on the 8-bit target.

## Improvements

- **R1: far rain (mid and high).** Two camera-centred, open cylinders around the drop box, at radius 900 and 2,500
  units, from 200 below to 1,500 above the camera. Drawn with a tiling streak texture scrolled down at the fall speed
  and slanted with the wind like the drops, alpha `0.6 x precipitation alpha x layer weight` (0.35 near, 0.25 far), lit
  by the fog colour (the far rain is the colour of the air), and faded where the scene is closer than the layer (the
  existing soft-particle depth fade, `soft particles = true` on the page). That gives rain in front of every hillside
  and down every street, behind the near drops, at the cost of two transparent draws. On low: none (today's look).
  - The streak texture is ours: a procedural 256 x 512 single-channel texture of thin vertical streaks, generated at
    startup. No art or licence.
  **As written on 2026-12-25 (OT3-1228, `?farrain=1` with `?shelter=1`, off, not run):** the two rings, but the streaks are a rule in the
  shader instead of a texture. No fade by depth: the rings are cut by what stands there. Nothing under a roof within the map, which is
  widened to 1,900 units for it (more objects in the map's pass each 0.5 s, and its step grows from 3 to 8 units). The rings go
  along with the player, so a runner sees them fall straight. Estimate 0.1 to 0.25 ms on the card on medium and high, only in rain.
- **R2: lamps light the rain (all tiers).** For the rain system only, a user value `rainPointLighting` that lets the
  vertex shader run the light loop (`pointLighting` without the early return), with a forward-scatter boost so drops
  between the eye and a lamp glint: `diffuse *= 1 + 2 x pow(max(dot(-viewDir, toLight), 0), 8)`. It is vertex work on
  1,300-2,600 quads (4 vertices each), at most `max lights` per drop: negligible. Rain then shows as bright streaks
  around every lantern at night, the look of rain in a lit street.
  **As written on 2026-12-25 (OT3-1232, `?rainlamps=1`, off, not run):** as above, but a drop has no side: the lamp's light does not go by
  the drop's one fixed normal (half the drops round a lantern would have stayed dark). The far rain and the splashes do not take lamplight.
- **R3: shelter for wetness (with `materials-pbr-lite.md` step 4).** Wet only where the sky is open: inside the
  occlusion map's box, `sky = depth test of the surface against orthoDepthMap` (the same test `applyOcclusionDiscard`
  does for drops), with 2 PCF taps for soft edges; outside the box, `sky = 1` (rely on the up-facing factor; the
  floors under awnings are nearby when they matter). Needs OT3-1148 on. Wetness also dries by place: open ground dries
  in 3 game minutes after the rain, as the pbr-lite note says; nothing else is tracked.
- **R4: puddles on roads (mid and high).** On terrain, `puddle = road(layer) x (slope < 6 deg) x
  step(0.62, noise(worldXY / 900))`, faded at the edges; on statics, the cobble and paving classes with an up-facing
  normal and the same noise. Inside a puddle: albedo x 0.55, roughness 0.05, the normal flattened to up, the sky
  colour estimate reflected through `fresnel` (the water's `lib/water/fresnel.glsl`), and `rainCombined` rings while it
  rains (the water's own code, `rain ripple detail` as on the page). With OT3-1153 on high, the screen-space
  reflection covers puddles for free. About a quarter of flat road surface becomes puddle (the noise threshold), and
  puddles fill and drain with `wetness` (radius grows from 0 to the mask over the first 60 s of rain).
- **R5: splashes on the ground (mid and high).** A second, GPU-only particle set: 300 small quads at random positions
  in the 600-unit box, reseeded every 0.25 s; the vertex shader reads `orthoDepthMap` for the height of the surface
  below (vertex texture fetch is fine on WebGL2 and WebGPU) and plays a 4-frame crown splash there; quads over water
  are dropped (the water has its rings). No CPU simulation and no readback. Needs OT3-1148.
  **As written on 2026-12-25 (OT3-1256, `?splash=1` with `?shelter=1`, off, not run):** the crown is not generated: the original has one,
  `meshes/rainsplash.nif`, 32 triangles with the raindrop's picture. 200 on medium, 300 on high. Each stays where it is in the world
  while the player walks. 19,000 to 29,000 small corners in one draw: estimate under 0.1 ms on the card, nothing on the CPU, only in rain.
  The map held no land, so with splashes it does: some 1 to 4 chunks of land, each once per group of its layers, into 256 x 256 pixels, every
  0.5 s or 64 units and not every frame. Estimate under 0.05 ms in the frames that draw it.
- **R6: lightning that lights the sky, not the sun (all tiers).** Keep the game's timing, odds, sounds and flash
  values (the storm stays the storm Morrowind players know); change where the light goes and its shape:
  - the flash adds to the fog and cloud colour in full and to the ambient at 0.6x, and **not to the sun colour**, so
    no shadows from the wrong side and no directional flash;
  - a slightly cool tint, `(0.85, 0.9, 1.0)`;
  - an envelope of one to three return strokes 60-120 ms apart, each decaying at the game's rate, the first 0.6 of
    the peak (strokes drawn from the strike's random stream so it stays deterministic per strike);
  - with OT3-1110's RGBA16F target the flash no longer clips on the land, and the tone curve rolls it off; eye
    adaptation (OT3-1109) ignores luminance spikes shorter than 0.5 s (adapt on a 1 s median, not the mean);
  - optional (high): delay the thunder sound by the strike's distance (0, 1, 2.5 or 4 s for distances 0-3), the way
    real thunder follows the flash.
- **R7: no lens droplets or screen streaks.** Rain on the "camera" would be an overlay; the clean-HUD rule
  (maintainer, 2026-12-01) keeps the screen free of them. Do not add.

## HOW-TO

**Files.** `openmw/apps/openmw/mwrender/sky.{hpp,cpp}` (R1's cylinders, R2's flag, R5's splash node),
`openmw/files/shaders/lib/core/lighting_vertex_impl.glsl` (R2), new `openmw/files/shaders/compatibility/rainfar.{vert,frag}`
and `rainsplash.{vert,frag}` (R1, R5), `openmw/files/shaders/compatibility/objects.frag` and `terrain.frag` (R3, R4,
through a new `lib/material/wet.glsl`), `openmw/apps/openmw/mwworld/weather.cpp` (R6),
`openmw/apps/openmw/mwrender/renderingmanager.cpp` and `postprocessor.cpp` (R6's uniforms, eye adaptation),
`openmw/apps/openmw/mwsound/` (R6's optional delay), the same shader files under `fsroot/resources/shaders/`,
`wasm-build/webgpu/permutations.mjs`, `play/index.html`.

1. **Prerequisite.** OT3-1148 (`weather particle occlusion = true` on the page, with its s1000 A/B) lands first: R3
   and R5 read its depth map.
2. **R2** (the smallest, all tiers).
   - `sky.cpp:473`: keep `simpleLighting`, add `mRainParticleSystem->setUserValue("rainPointLighting", true)`.
   - `shadervisitor.cpp:774-781`: read it and set `defineMap["rainPointLighting"] = "1"`.
   - `lighting_vertex_impl.glsl:36`: `#if (@simpleLighting && !@rainPointLighting) || (@particle && !@particlePointLighting && !@rainPointLighting)`.
   - In the rain's vertex lighting, multiply each point light's diffuse by the forward-scatter term above
     (`toLight` = normalised light position minus vertex, view space).
   - The rain needs a light list. It sits under the sky node: check that this is inside the `SceneUtil::LightManager`
     subtree, and give the particle system a `SceneUtil::LightListCallback` cull callback
     (`components/sceneutil/lightmanager.cpp:695`), as terrain chunks get theirs (`components/terrain/chunkmanager.cpp:299`).
     The drops all lie within 300 units of the camera, so the lights nearest the camera are the right ones.
3. **R1** (`sky.cpp`, `createRain`): add `mRainFarNode` with two `osg::Geometry` cylinders (24 segments, open), a
   `rainfar` program, the procedural streak texture (`osg::Image` 256 x 512 R8, built once: per column a random phase,
   a streak 20-60 px long every 120-200 px, values 0-255 with a 2-px soft edge), `TRANSPARENT_BIN`, depth test on,
   depth write off. Uniforms: `rainScroll` (time x 575 / layer height), `rainSlant` (the angle from `sky.cpp:628`),
   `rainAlpha` (`mWeatherAlpha x 0.6`), `fogColor`. The fragment shader fades by `clamp((sceneDepth - fragDepth) / 300,
   0, 1)` using the soft-particle depth input. Node mask `Mask_WeatherParticles`, under `mUnderwaterSwitch` like the
   drops. Setting `[Shaders] far rain` (page: mid and high).
4. **R3 and R4** (`lib/material/wet.glsl`, used by `objects.frag` and `terrain.frag` after the albedo is known):
   - `float skyOpen(vec3 worldPos)`: inside the occlusion box, compare the surface's depth in `depthSpaceMatrix` with
     `orthoDepthMap` (2 taps), else 1. The map and matrix are on the sky node today (`PrecipitationOcclusionUpdater`,
     `precipitationocclusion.cpp:22-41`); move the binding to the scene root while it rains.
   - `wet = wetness x skyOpen x smoothstep(0.5, 0.9, normalWorld.z)`; then pbr-lite's darken and roughness change.
   - Puddles: terrain passes the layer's road flag (a per-layer uniform set in `components/terrain/material.cpp` from
     the texture name: `road` or `cobble` in the `LTEX` file name); objects use pbr-lite's class id. `puddle` as above;
     inside it, override albedo, roughness and normal, add `rainCombined(worldPos.xy / 1000.0, osg_SimulationTime) x
     rainIntensity` to the normal (include `lib/water/rain_ripples.glsl`), and reflect `skyColorEstimate` through the
     water's Fresnel.
   - Setting `[Shaders] wet surfaces` (page: low wetness only; mid and high wetness and puddles).
5. **R5** (`sky.cpp`): `mRainSplashNode`, one `osg::Geometry` of 300 quads with per-vertex seeds, the `rainsplash`
   program, `orthoDepthMap` and `depthSpaceMatrix` bound. The vertex shader picks `xy = cameraXY + (hash(seed,
   floor(t x 4)) - 0.5) x 600`, `z` from the depth map (reverse-Z aware, as `applyOcclusionDiscard` is), and discards
   (zero-size quad) when the surface is the water plane or above the camera. Frame = `fract(t x 4) x 4`. A 64 x 16
   splash strip generated at startup (four frames of a crown), no art.
6. **R6** (`weather.cpp:1263-1267`): replace the three additions with `mResult.mFogColor += flash x tint;
   mResult.mAmbientColor += flash x tint x 0.6f;` and leave `mSunColor`. In `Weather::lightningAndThunder` store the
   strike time and up to two restroke offsets (60-120 ms) from the same PRNG; `calculateThunder` returns the
   envelope's value instead of the plain decay. Eye adaptation (OT3-1109's shader) keeps a 1 s window of luminance and
   adapts to its median. Optional sound delay: queue `playSound(mThunderSoundID[distance])` by `{0, 1, 2.5, 4}[distance]`
   seconds through the sound manager's delayed queue (or a small timer list in `WeatherManager`). Setting
   `[Weather] sky lightning = true` (page: every tier).
7. **WebGPU.** Add `rainfar`, `rainsplash` and the `rainPointLighting`, `wetSurfaces` variants to
   `wasm-build/webgpu/permutations.mjs`; R5 needs a vertex-stage texture binding for `orthoDepthMap`
   (`osg_wgpu_bridge.cpp`: check that vertex-stage sampled textures are allowed in its bind group layout).
8. **Page switches** (`play/index.html`): `?farrain=0`, `?rainlamps=0`, `?wet=0` (pbr-lite's), `?puddles=0`,
   `?splash=0`, `?skyflash=0`.
9. **Test.**
   - s1280 with `DRAWUP_WEATHER=4` (Rain; the env is added by `weather-overcast-light-cloud-shadows.md`'s how-to) at
     `seyda-street`, `balmora-street` and `isles-fields`, noon and night, 60 s after the weather is filed (rain at full
     strength; wetness ramps in 30 s), each place with all switches at 0 and at their defaults:
     - noon, `isles-fields`: streaks visible against the far hills with R1 (a 20 s still shows motion in the far half
       of the frame), none at `?farrain=0`;
     - night, `balmora-street`: drops near a lantern at least 3x brighter than drops in the open with R2;
     - noon, `seyda-street` and `balmora-street`: roads darker by 15-25% and puddles on the flat road; the ground under
       an awning or a tree within 300 units stays dry (R3); puddle rings animate between two frames 0.25 s apart.
   - s1000's rain and thunder states (`S1000_STATES=rain,thunder`) on both renderers: no `[gpu] wgsl miss`, frame
     cost in rain within the cost lines below.
   - R6: a Thunderstorm still at `isles-fields`, night, 60 s at 10 frames a second, `?skyflash=0` and default:
     per-frame mean luma. Default: peaks have 1-3 sub-peaks, no frame of the land above the Clear-noon mean, no
     shadow edges in the peak frames (shadow edges flash today); the strike count matches within the odds (about 4 a
     minute).
   - Unit: a host test of the envelope (a strike at distance 0 gives a first peak of 1.0, at most two restrokes inside
     0.25 s, decay at 4 a second); a test of `skyOpen` on a synthetic depth map (a roof at 300 units above a floor:
     the floor reads 0, the open ground 1).
10. **Cost per tier** (reference iGPU, 1080p; rain is 11% of the time, 20% at the start towns; nothing below runs in
    dry weather).
    - Low: R2 (vertex light loop on the drops, under 0.05 ms), R3's wetness without puddles (a few ALU per lit pixel
      plus 2 depth taps inside the box: about 0.05 ms), R6 (CPU only). No R1, R4, R5.
    - Mid: R1 (two transparent cylinders; the far one covers about half the screen at alpha 0.25: 0.1-0.25 ms), R4
      (one noise and one ripple evaluation on flat road pixels only: 0.05-0.15 ms in a town), R5 (300 quads, 1,200
      vertex fetches of the depth map: under 0.05 ms). About 0.3-0.5 ms in rain.
    - High: as mid; with OT3-1153 the puddles reflect the scene at no extra cost.
    - Memory: the streak texture 128 KB, the splash strip 1 KB.
    - WebGPU: the same, plus the corpus variants.
    - Licences: none. All of it is our own code on GPL-3.0 OpenMW, the textures are generated at startup, and the
      ripples are OpenMW's own `rain_ripples.glsl`. Community prior art found (Reality Water and OpenMW Water Shader
      Enhanced on Nexus) is water-only and of unstated licence; nothing is ported from it.
11. **Order.** R2 and R6 are small, all-tier changes: bake E (free realism) in `order-of-work-top10-realism.md`, with
    OT3-1148. R3 and R4 go with the pbr-lite materials (they need its classes and wetness). R1 and R5 come after, on
    mid and high. Judge R4's coverage (the 0.62 noise threshold) on the `seyda-street` and `balmora-street` rain
    frames before it goes on by default.
