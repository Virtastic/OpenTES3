> Superseded in part (pass 82): OT3-1119 (aerial perspective) was Cancelled as a duplicate of OT3-1186 (coordinator decision 2026-12-01): the far-vista tint and desaturation is built once there, as the height-aware exponential haze. E1's goal stands under OT3-1186; the exponential-fog path continues under OT3-1115/OT3-1172 (page switch ?expfog=1, OT3-1546).

# Exterior fog: clear weather has no aerial perspective left, storms are a wall at 17 m, and the tone curve must spare the horizon

Area: realism track R3 (aerial perspective and fog) and R1 (the tone curve). Priority: **P1** for E0 (an A/B with one
settings line) and E4 (a rule OT3-1110 must follow before it ships), **P2** for E1-E3.
Related tickets: OT3-1119 (aerial perspective), OT3-1115 (height fog and god rays), OT3-1110 (HDR and the filmic
curve), OT3-1141 (sky scattering, `sky-scattering-from-weather-colours.md` S2), OT3-958 (the fog reference the
maintainer chose). Researched 2026-12-01 (ninth standing agent) from the fog code, the page's settings, the
Morrowind.ini weather table (`openmw/files/openmw.cfg` fallback lines) and a read-only terrain scan of the three ESMs
(every `LAND` height map, `CELL` regions, `REGN` weather chances; a scratchpad ray-marcher; nothing in the repo).
Answers queue item 4 of pass 11.

## Today (code read)

- With `use distant fog = true` (`play/index.html:3099-3109`) the land fog is `start = f * (18432 - o * 24576)`,
  `end = f * (1 - o) * 24576` with each weather's factor `f` and offset `o` (`weather.cpp:663-672`), clipped so it
  ends at the tier's view distance (`mwrender/webfog.hpp`, OT3-917). The fog is linear and radial (`fog.glsl:7-23`),
  in the weather's fog colour, and the last 10% of the vista fades into the sky RTT (`sky blending start = 0.9`).
- **The Morrowind.ini fog depths are unused on the web.** `FogManager::configure` (`fogmanager.cpp:52-73`) reads
  `fogDepth` only on the classic path, so `Weather_*_Land_Fog_Day_Depth` / `_Night_Depth` (Foggy 1.0 by day, **1.9 at
  night**; Blizzard 2.8) and the `Weather_Fog_*_Time` transitions do nothing: night fog is day fog.
- `[Fog] exponential fog` exists upstream (`fog.glsl:13-14`, define `@exponentialFog`, `renderingmanager.cpp:248-250`)
  and is off. On WebGL2 it is a settings line; WebGPU bakes the define as `'0'` (`wasm-build/webgpu/permutations.mjs:40,
  58, 383`).
- Scale: about 70 units to a metre, so a cell is ~117 m and the high tier's vista (16384) ~234 m. Real clear air
  would put about 4% haze at the vista's edge: the game's geography is compressed, and the original's fog was scaled
  to it. Any aerial term must be too.

## Measured

**Terrain** (1,436 `LAND` records, every fourth vertex): 55% of vertices above water; land height p25 / p50 / p75 /
p90 = 728 / **1304** / 2464 / 4376 units, max 18,952 (Red Mountain). Bitter Coast p50 384, Ascadian Isles 752, West
Gash 1504, Ashlands 2296, Red Mountain 10,792. Towns: Seyda Neen ~100, Vivec 80-580, Balmora 400-1500, Ald-ruhn
1400-2900, Ghostgate 1944.

**Weather time, weighted by land cells per region** (`REGN WEAT`): Clear 18%, **Cloudy 35%**, Foggy 11%, Overcast
15%, Rain 5%, Thunder 5%, Ash 5%, Blight 3%, Snow 1.5%, Blizzard 1.5%. Clear, Cloudy and Overcast are **68%** of the
time; the Ascadian Isles (the start) are 45% Clear and 45% Cloudy.

**What a level look sees** (16 towns and 24 random land points, eye 120 units above ground, 8 headings each, vertical
FOV 60, 16:9, 48 x 27 rays; terrain and water only, so statics that hide far land in towns are not counted): 69% of
the rays hit land or water within 16384. Of those, 49% within 512 units (the ground at the feet), 16% at 512-1024,
12% at 1-2k, 10% at 2-4k, 9% at 4-8k, 3% at 8-12k, 1.3% at 12-16k.

Haze on those surface pixels (0 = clear, 1 = fog colour; "crisp" = under 5%, "gone" = over 95%; vanilla is the
classic path at its maximum view distance 7168, where land past 7168 is not drawn and counts as gone):

| weather | vanilla day: mean / crisp / gone | web high (range) | web mean / crisp / gone |
|---|---|---|---|
| Clear | 0.12 / 79% / 7% | 12288-16384 | **0.01 / 99% / 0%** |
| Cloudy | 0.13 / 78% / 7% | 12288-16384 | 0.01 / 99% / 0% |
| Overcast | 0.13 / 79% / 7% | 12288-16384 | 0.01 / 99% / 0% |
| Rain | 0.14 / 73% / 7% | 7987-11059 | 0.03 / 95% / 2% |
| Thunderstorm | 0.22 / 38% / 7% | 6758-9830 | 0.05 / 93% / 3% |
| Foggy | 0.22 / 38% / 7% (night 0.59 / 0%) | 2212-3441 | 0.19 / 78% / 16% |
| Ashstorm | 0.29 / **0%** / 7% | 1229-2458 | 0.26 / **68%** / 21% |
| Blight | 0.29 / 0% / 7% | 737-1966 | 0.31 / 60% / 25% |
| Snow | 0.22 / 38% / 7% | 4301-7373 | 0.09 / 88% / 6% |
| Blizzard | 0.72 / 0% / 8% | 197-1180 | 0.48 / 27% / 34% |

Mid (9216-12288) and low (6144-8192) differ only in the light weathers (Clear mean 0.02 and 0.06).

Readings:

1. **The light weathers lost aerial perspective entirely.** In 68% of the game's weather, on the high tier, 99% of
   the land carries no haze at all, then the last quarter of the vista fades out. The original hazed every hill past
   about 2,200 units toward the weather's fog colour; that blue-grey depth is much of Morrowind's look. OT3-958 pushed
   the start out on purpose (the near scene read as "washed out" at 0.5); the problem is the shape, not the amount.
2. **Thick weathers are clear air with a wall.** An ashstorm on the web leaves 68% of the land crisp, then goes from
   0 to 100% between 1,229 and 2,458 units (17 m); the original's ash started at the player's feet (depth 1.1: 9% at
   0, 22% at 1,024). Blight, Foggy and Blizzard do the same. A storm that is clear around you and opaque 17 m out
   reads as a fog wall, not as weather.
3. **Night fog is day fog.** Foggy nights were nearly twice as thick in the original (depth 1.9: 47% at the player's
   feet), Thunderstorm, Snow and the storms 9-20% thicker.

**Tone curve** (OT3-1110), the weathers' day fog colours as displayed today (`adjustments`, gamma 1.2) and under the
candidates (luma 0-255, saturation):

| colour | today | Reinhard shoulder at 0.6 (display) | PBR Neutral as published | PBR Neutral, F0 = 0 |
|---|---|---|---|---|
| Clear fog day (206,227,255) | 229 | **204** | 217 | 219 |
| Cloudy fog day (245,235,224) | 239 | **207** | 231 | 233 |
| Clear sunrise (255,189,157) | 209 | 195 | 196 | 200 |
| Foggy day (150,187,209) | 191 | 186 | 185 | 191 |
| Ashstorm (124,73,58) | 99, sat 0.47 | 99 | **82, sat 0.67** | 99, sat 0.47 |
| Blight (128,19,19) | 54, sat 0.80 | 54 | **36, sat 0.95** | 54, sat 0.80 |
| lit rock (0.45 grey) | 131 | 131 | 119 | 131 |

A shoulder that starts at 0.6 display greys the clear and cloudy horizons by 11-13%; the published Khronos PBR Neutral
subtracts its 0.04 "F0" toe in linear, which turns the ash and blight fogs 17-33% darker and nearly pure red. PBR
Neutral with the toe off (compression from 0.76 linear = 0.88 display) leaves every storm palette and all lit land
untouched and dims only the two brightest fogs by 3-4%.

## Proposal

**E0. A/B the upstream exponential fog now** (WebGL2, one settings line). With today's ranges it hazes clear weather
from 6,144 out (33% at 8,192, 70% at 12,288, 86% at the vista, the sky blend hides the rest) and starts storms nearer
(Ashstorm 36% at 1,024 instead of 0). Mean haze: Clear 0.03 (from 0.01), Ashstorm 0.31, crisp 55% (from 68%). It is
a measurement, not the answer: it ties the haze to the LOD-hiding range and cannot give near storms their start.

**E1. An aerial haze layer under the land fog, every weather, with height.** Keep the linear land fog as the cap
that hides the vista's edge (and keeps each weather's visibility what OT3-917 and OT3-958 made it), and multiply in
an exponential haze:

`haze = 1 - (1 - fogLinear) * exp(-sigma * max(0, d - d0) * rho)`

- `sigma` and `d0` from the weather's own visibility `V = f * (1 - o) * 24576` (the unclipped land fog end):
  `sigma = 3.43e-5 * 24576 / V`, `d0 = 1024 * V / 24576`. Clear: no haze within 1,024 (the near scene stays as it
  is), 3% at 2,048, 10% at 4,096, 22% at 8,192, 32% at 12,288, then the linear end.
- `rho`, the mean density along the ray in an exponential atmosphere, from the camera height `zc` and the surface
  height `zp` (both clamped at sea level), closed form: `rho = exp(-(zc - 1300) / H) * (1 - exp(-dz / H)) / (dz / H)`,
  `dz = zp - zc` (1 when `|dz/H|` is tiny), clamped at 3. 1300 is the median land height, so a typical look is
  unchanged; `H` by weather: 1800 for Clear, Cloudy and Overcast, **700 for Foggy** (mist that lies in the valleys:
  a hill 2,500 units above the eye at 6,000 units is 32% hazed instead of 76%), 2500 for rain and snow, 3000 for ash
  and blight (it fills the air).
- Night: `sigma` times `fogDepth(hour) / dayDepth` (Foggy 1.9x, Snow and Thunderstorm 1.2x, the storms 1.1x), through
  the weather's existing hour interpolation (`weather.cpp:1303`): this is where the unused Morrowind.ini night depths
  come back.

Result on the high tier: Clear mean 0.04, crisp 81% (vanilla 79%, today 99%), nothing gone; Cloudy 0.04 / 79%;
Overcast 0.05 / 74%; Rain 0.10 / 67%. Valleys seen from a hill are hazier (eye at 3,000 over land at 300: 14% at
6,000), Seyda Neen's shore looking along the water 26% at 6,000.

**E2. Thick weathers start at the eye, shaped by the original's depth.** For a weather whose `fogDepth(hour) >= 1`,
set the linear start to `end * (1 - fogDepth)` (at or before 0) and keep the end: the original's shape at the web's
visibility. Ashstorm by day: 9% at the feet, 47% at 1,024, 85% at 2,048, gone at 2,458 (crisp 0%, as in the
original); Foggy by day 15% at 512, 60% at 2,048; Foggy at night 47% at the feet. No wall. E1's exponential is off
for these weathers (`sigma = 0` once `fogDepth >= 1`), so the two never double up. Blizzard keeps the original's 2.8
(64% at the feet); it is Solstheim's, 1.5% of the time.

**E3. The haze takes the sky's horizon colour, not one flat colour.** Whatever `sky-scattering-from-weather-colours.md`
S1/S2 put at the horizon in a given direction (the weather's fog colour plus the Henyey-Greenstein sun-side glow in
its sunrise/sunset fog colour), the haze and the land fog use the same function of the world view direction. At dawn
the hills toward the sun glow peach and those opposite stay blue-grey, as the sky behind them does, and the land
meets the sky at the same colour so the sky blend has no band to hide. One shared include, evaluated per fragment.

**E4. The tone curve rule for OT3-1110:** PBR Neutral on linearised values with the toe off (`F0 = 0`; compression
from 0.76 linear, 0.88 display), or any curve that is the identity up to 0.88 display. Not a shoulder from 0.6, not
the published toe. Fog and sky pass through the same curve as the land (they do: the tone map is a post pass over
the whole frame), so the haze never ends up darker than the land it covers. If OT3-1110 later raises the sun into
HDR (>1), the fog colour, the sky and the ambient must take the same exposure factor, or sunlit land becomes brighter
than the sunlit air in front of it.

Not proposed: a physical absolute-scale atmosphere (Bruneton, Hillaire): at Morrowind's scale it would show almost
nothing, and its colours would replace the weathers' palette. The coefficients above are the original's fog moved
onto the web's ranges, so every weather keeps Bethesda's colours.

## How-to

1. **E0** (QA, no rebake on WebGL2): `play/index.html`, `[Fog]` block (:3074-3109), add
   `(/[?&]expfog=1\b/.test(location.search) ? 'exponential fog = true\n' : '')`. WebGPU needs the define first:
   `permutations.mjs` reads it from the settings like `radialFog` (:40, :58, :383) and `wgsl-bake.mjs` bakes both
   values (engine rebake). Run s990's OT3-958 views (inland, coast, grazing) at hours 12 and 7 in Clear, Foggy and
   Ashstorm with and without `expfog=1`: in `wasm-build/look-ab.mjs`, `SETTING_OF` (:218) gets
   `expfog: ['Fog', 'exponential fog', (v) => (Number(v) === 1 ? 'true' : 'false')]` and `TICKETS` (:126) an entry
   beside OT3-958's (:162) with variants `high-base`, `high-expfog {expfog: 1}` (`MEASURE_LOOK_WEATHER` for the
   weathers); `server/test/webgfxsettings.test.ts` then checks the line reaches the settings.
2. **E1, the uniforms:** `FogManager` gains `mAerialSigma`, `mAerialStart`, `mAerialHeight`; `configure(...)` (the
   weather overload) computes them from `dlFactor`, `dlOffset` and a new `fogDepthRatio` argument (the weather sets
   `mResult.mFogDepthRatio = current.mLandFogDepth.getValue(hour) / dayDepth`, lerped in transitions next to
   `mDLFogFactor`, `weather.cpp:1309, :1375`), and `H` from a per-weather table beside `addWeather` (:663-672; a
   fallback key `Weather_<name>_Aerial_Height` so an operator can tune it). Interiors and underwater set
   `mAerialSigma = 0`. `RenderingManager` writes them as uniforms on the scene root stateset with the camera's world
   height and the world up vector in view space (`viewMatrix * (0,0,1,0)`), next to `setFogColor` (:796-804, :1318).
3. **E1, the shader:** `files/shaders/compatibility/fog.glsl`, `applyFogAtDist`: after `fogValue`, under
   `#if @aerialHaze` (new define, `shadermanager.cpp:1208` default `"0"`, set in `renderingmanager.cpp:248-250` from
   `[Fog] web aerial haze`), compute `zp = cameraZ + dot(viewPos, worldUpView)`, `rho` as above, and
   `fogValue = 1.0 - (1.0 - fogValue) * exp(-aerialSigma * max(0.0, dist - aerialStart) * rho)`. `applyFogAtPos`
   already has the view position; terrain, objects, groundcover, water and `bs/` shaders all call it, so one change
   covers every surface (and the water, which a depth-based post pass would miss: prefer this over OT3-1119's
   `aerial.omwfx` sketch). WebGPU: the define and three uniforms in `permutations.mjs` and the fragment block
   (`wgsl-prep.mjs` regenerates `wgsl/out`).
4. **E2:** `mwrender/webfog.hpp` `distantLandFog(...)` takes `fogDepth`; when it is at least 1, `start = end * (1 -
   fogDepth)` after the clip. Extend the host-compiled webfog check in `server/test/webgfxsettings.test.ts` (:64-75,
   which already builds `webfog.hpp` with the host c++) with the depth argument: Ashstorm 1.1 gives start -246, end
   2458; Clear unchanged; a clipped Clear unchanged.
5. **E3:** move S2's horizon function into `files/shaders/lib/sky/horizon.glsl` (sun direction, fog colour, glow
   colour, sun visibility: the uniforms S2 already adds) and call it from `fog.glsl` with the world view direction in
   place of `gl_Fog.color` for the land fog and the haze (exteriors only). Ship E3 with or after S1/S2, never before.
6. **E4:** in OT3-1110's curve pass (`adjustments.omwfx` or its successor), the PBR Neutral body with `offset = 0`,
   before the gamma line; a Lua-runner-style table test is not possible for a shader, so add a host test in
   `server/test/` that runs the same formula in JS over the weather colours above and fails if any storm colour
   changes by more than 1 level or any fog colour by more than 5%.
7. **Settings:** `[Fog] web aerial haze = true` on every tier (the page writes it in the `modernfog` branch;
   `?aerial=0` for the A/B); E2 always with the distant fog; E3 with S1/S2; `?expfog=1` stays QA-only.
8. **Test:** s990 views at hours 7, 12, 19 and 22 in Clear, Cloudy, Foggy and Ashstorm, `aerial=0` against default;
   s1280 draw-up (`seyda-street`, `balmora-street` for the near scene; `isles-fields`, `ghostgate` for the far land). **Pass:** the near quarter
   of the frame within 1 luma level of `aerial=0` in Clear; the far land (rows above the horizon's first 10%) moved
   toward the fog colour by 15-35% in Clear and Cloudy; in Ashstorm no frame shows a horizontal step of more than 25
   levels between neighbouring 16-pixel bands of land (the wall gone); Foggy at 22:00 visibly thicker than at 12:00.
   WebGPU against WebGL2 with s989 (ssim >= 0.80, as the sky note asks).

**Cost per tier.** E0 nothing (a define). E1: one `exp`, one `exp` for `rho` and about 12 ALU per fragment in every
lit shader, all tiers (about 0.05-0.1 ms at 1080p on an integrated GPU, overdraw included); no CPU. E2: nothing (two
lines at fog configuration). E3: one `pow` and about 10 ALU more per fragment, outdoors. E4: inside OT3-1110's pass.
Download: none. Licences: formulas only (the exponential-atmosphere integral is textbook; PBR Neutral is the Khronos
reference, Apache-2.0). **Needs:** E0 the page only (WebGL2); E1-E3 an engine rebake (C++ and shaders, both
renderers); no peer rebuild.
