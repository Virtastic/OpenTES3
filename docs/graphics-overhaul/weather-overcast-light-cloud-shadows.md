# Overcast light and cloud shadows: hard sun shadows under a sunless sky (OT3-1065, pass 21)

**Priority: P1.** Realism track, related to OT3-1048 (cascades), OT3-1145 (soft PCF), OT3-1146 (night shadow floor),
OT3-1142 (moon phase), `sky-scattering-from-weather-colours.md`, `clouds-filtering-repetition-detail.md` and
`fog-exterior-aerial-weather.md`. Notes only. Measured on the retail masters and `Morrowind.bsa` (read-only), and on
the weather table in `fsroot/openmw.cfg`, with scratch readers that are not in the repo.

## What happens today

The sun is one directional light. `doLighting` (`openmw/files/shaders/lib/core/lighting_fragment_impl.glsl:29-32`)
computes `sun colour x lambert`, then multiplies it by the shadow map's `shadowing`, the same way in every weather.
Weather changes only the colours: each weather's `Sun_Day_Color` and `Ambient_Day_Color` (fallback lines in
`fsroot/openmw.cfg`). So under an overcast, rainy or stormy sky, with no sun disc and a sky that is 100% cloud, every
tree, wall and NPC still throws a sharp shadow map shadow from the hidden sun, and the shade under it is as deep as on
a Clear day.

**The contrast, from the game's own colours.** Daylight luma of the ambient and the sun colour, and the ratio of lit
ground (N.L = 0.7) to ground in shadow, `(ambient + 0.7 sun) / ambient`:

| weather | time share (cells) | ambient | sun | lit : shadow | `Glare_View` | cloud texture: mean alpha, alpha over 0.9 |
|---|---|---|---|---|---|---|
| Clear | 18.3% | 0.55 | 0.99 | **2.26** | 1 | 0.25, 0% |
| Cloudy | 36.2% | 0.57 | 0.94 | 2.16 | 1 | 0.74, **44%** |
| Foggy | 10.8% | 0.42 | 0.50 | 1.85 | 0.25 | 0.79, 33% |
| Overcast | 14.1% | 0.38 | 0.66 | **2.23** | 0 | 1.00 |
| Rain | 5.4% | 0.43 | 0.61 | **2.00** | 0 | 1.00 |
| Thunderstorm | 5.4% | 0.35 | 0.56 | **2.12** | 0 | 1.00 |
| Ashstorm | 4.7% | 0.21 | 0.61 | **3.03** | 0 | 1.00 |
| Blight | 2.4% | 0.23 | 0.45 | 2.34 | 0 | 1.00 |
| Snow, Blizzard | 1.4% each | 0.38 | 0.66 | 2.23 | 0 | 1.00 |

(Time share: `REGN WEAT` chances weighted by the exterior cells of each region, 1,549 cells in the three masters.
Luma is Rec. 709 on the 0-255 colours. Cloud alpha is read from the 512 x 512 A8R8G8B8 layers in `Morrowind.bsa` and
`Bloodmoon.bsa`.)

- **35% of the game's weather time has no sun in the sky** (`Glare_View` 0: Overcast, Rain, Thunderstorm, Ashstorm,
  Blight, Snow, Blizzard), and Foggy (11%) has a quarter of one. Yet the shadows in those weathers are as hard and as
  deep as on a Clear day: a 2.0-2.2x drop under Overcast, Rain and Thunderstorm against 2.26x in Clear, and **3.0x in
  an Ashstorm**, the deepest of all, because its ambient is the lowest. In the real world, shade under a full overcast
  is 1.1-1.3x darker than the open ground, with no edge.
- `Glare_View` is the game's own "how much sun is there" figure, already read per weather and interpolated across
  transitions (`weather.cpp:1029-1032`, `:1384`). It reaches the renderer only as the sun's **specular** strength
  (`RenderingManager::setSunColour(..., sunVis)`, `weather.cpp:915`, `renderingmanager.cpp:597`) and the sun glare.
  The diffuse light and the shadows ignore it.
- **Cloudy is 36% of the time and its sky is 77% cloud** (alpha over 0.5; dense cores over 0.9 on 44%), but the land
  is lit evenly, as if the sky were Clear. There are no cloud shadows at all. Real broken cloud makes slow patches of
  shade drift across the land; this is one of the strongest cues of outdoor scale.
- **The shadow pass still runs** in every one of those weathers: the cull and draw of every caster per cascade (mid
  2 x 2048, high 2 x 4096 since OT3-1048). In a third of the game's time it draws shadows that should not be there.

## Improvements

- **O1: let the weather's sun visibility decide the shadows (all tiers that have shadows).** A uniform
  `sunDirectness` = the interpolated `Glare_View` of the current weather (not the night `glareFade`: Clear nights keep
  their moon shadows, OT3-1146 and OT3-1142), 1 in interiors. In the shader, the sun term splits into a direct part,
  shadowed, and a diffuse part spread over the sky dome, unshadowed:

  `diffuse = sun x (d x shadowing x N.L + (1 - d) x k x (0.5 + 0.5 N.up))`, with `d = sunDirectness` and `k = 0.75`.

  - Clear and Cloudy (d = 1): bit-for-bit today.
  - Overcast and Rain (d = 0): no shadow map term; walls facing away from the hidden sun are no longer black-sided,
    and flat ground at noon is 0.38 + 0.75 x 0.66 = 0.88 against today's 0.38 + 0.66 x 0.98 = 1.03 (14% darker in
    the open, and the shade under trees, today 0.38, becomes the same 0.88: a 1.0x drop, softened only by O3's
    contact occlusion and OT3-1133's SSAO). The weathers keep their colours and their mood; only the hard edges go.
  - Foggy (d = 0.25): shadows at a quarter strength, about a 1.1x drop instead of 1.85x.
  - Ashstorm (d = 0): the 3.0x shadows go; its red-brown light stays (see O4 for its sun disc).
  - Specular already follows `sunVis`; leave it.
- **O2: skip the shadow pass when nothing would show it.** When `sunDirectness` is under 0.02 for both the current and
  the next weather (no transition towards a sunny one) and the player is outdoors, call
  `MWShadowTechnique::disableShadows(true)` (the dummy state that interiors without shadows already use,
  `shadow.cpp:225`); `enableShadows()` when it rises. No shader recompile: the dummy shadow map returns full light.
  The whole cascade cull and draw is saved for 35% of the weather time. That is a realism change that also gives
  frame time back, which `budget-realism-per-tier-combined.md` R-1 asks for before anything GPU-heavy.
- **O3: keep a trace of contact shade under the overcast.** With the shadow map gone at d = 0, things look pasted on.
  Morrowind's land already has painted sky occlusion under its trees (`terrain-vertex-colour-baked-shade.md`, V2's
  `occ`), and OT3-1133 brings SSAO; both act on the ambient term, which is what overcast light is. Under d < 1, apply
  them to the `(1 - d)` diffuse part too (it is sky light). That is a free reuse: no new pass.
- **O4: cloud shadows in Cloudy and Clear (mid and high).** A world-anchored projection of the **same** cloud texture
  the sky shows, offset along the sun direction and scrolled with the sky's own `mCloudAnimationTimer`:
  `cloud = texture(cloudTex, (worldXY + sunDir.xy / sunDir.z x H) / T + scroll).a`,
  `direct *= 1 - s x smoothstep(0.6, 0.95, cloud)` with `T` = 16,384 units per texture tile (two cells),
  `H` = 6,000 units, `s` = 0.5. `cloud` cross-fades between the two cloud layers with `mCloudBlendFactor`, as the sky
  does.
  - Clear's layer never exceeds 0.9 alpha and only 1% exceeds 0.75, so a Clear day stays unshaded. Cloudy's dense
    cores (44% of the texture) give drifting patches 1-3 cells across; at Cloudy's speed (`Cloud_Speed` 2:
    `duration x 2 / 400` UV per second, `sky.cpp:568`) they cross the land at about 80 units per second, a slow walk.
  - In the overcast weathers O1 has already removed the direct light, so O4 does nothing there; in transitions the two
    blend.
  - The mean darkening of a Cloudy day is about `s x coverage x sun / (ambient + sun)` = 0.5 x 0.5 x 0.94 / 1.5, about
    15%. Eye adaptation (OT3-1109) gives most of it back; the patches are what remains. `s` is the one knob to judge on
    frames.
  - The sky dome's own UVs are a planar top-down projection (`clouds-filtering-repetition-detail.md`: 400 dome units
    per tile), so the patches move in the same direction as the clouds overhead, at a world scale chosen for the land.
- **O5: the Ashstorm and Blight sun.** Their `Glare_View` is 0 but their sun colours are strong (0.61, 0.45): the
  storm light is diffuse and red. O1 already handles it. Nothing else to do.

## HOW-TO

**Files.** `openmw/files/shaders/lib/core/lighting_fragment_impl.glsl` (`doLighting`), the same file under
`fsroot/resources/shaders/lib/core/`, `openmw/files/shaders/compatibility/objects.frag`, `terrain.frag` and
`groundcover.frag` (O4's sample, through a new `lib/sky/cloudshadow.glsl`), `openmw/apps/openmw/mwworld/weather.cpp`
(the value), `openmw/apps/openmw/mwrender/renderingmanager.{hpp,cpp}` (the uniform, O2's switch),
`openmw/apps/openmw/mwrender/sky.{hpp,cpp}` (O4: expose the cloud textures, blend factor and animation timer),
`openmw/components/sceneutil/shadow.{hpp,cpp}` (O2), `wasm-build/webgpu/permutations.mjs` (a define per variant),
`play/index.html` (the page switches).

1. **The value** (`weather.cpp`, `WeatherManager::update`, beside the `setSunColour` call at `:915`): compute
   `float direct = mResult.mGlareView;` (already the interpolated `Glare_View`; do not multiply by `glareFade`, which
   is the day-night fade) and call a new `mRendering.setSunDirectness(isExterior ? direct : 1.f)`.
2. **The uniform** (`renderingmanager.cpp`): `sunDirectness` (float) and `viewUp` (vec3, the view matrix times
   `(0, 0, 1, 0)`, set where the other per-frame view uniforms are set) on the scene root's state set, next to
   `mSunLight`'s uniforms, so every lit shader sees them, groundcover and the `bs/` shaders included. Default 1, so a
   shader that does not use it renders as today.
3. **The shader, O1** (`lighting_fragment_impl.glsl`, `doLighting`, behind `#if @weatherLight`):
   ```glsl
   calcDirectionalLighting(sun, viewDir, viewNormal, shininess, diffuseLight, ambientLight, specularLight);
   float d = sunDirectness * cloudShadow;            // cloudShadow = 1.0 when O4 is off
   vec3 skyPart = lcalcDiffuse(0) * (0.75 * (0.5 + 0.5 * dot(viewNormal, viewUp)));
   diffuseLight = diffuseLight * shadowing * d + skyPart * (1.0 - sunDirectness) * skyOcclusion;
   specularLight *= shadowing * d;
   ```
   - `skyOcclusion` is 1.0 until O3's inputs exist (the terrain note's `occ` on the land; SSAO's term where OT3-1133
     lands).
   - `lcalcDiffuse(0)` is the sun colour, as in `calcDirectionalLighting`. The groundcover's two-sided `lambert`
     (`lib/light/util.glsl:18-33`) is left alone; the sky part covers its backs anyway.
   - The define goes in `ShaderManager`'s global defines (`renderingmanager.cpp:252`, beside `particlePointLighting`),
     driven by `[Shaders] weather light = true`; the page sets it on every tier that has shadows.
4. **O2, the shadow skip** (`renderingmanager.cpp`, in `setSunDirectness`): keep a flag; when `direct < 0.02` and the
   weather manager reports no transition towards a weather with `Glare_View > 0`, call
   `mShadowManager->setWeatherSuppressed(true)`, a new `ShadowManager` method that calls
   `mShadowTechnique->disableShadows(true)` when outdoors and records the state so `enableOutdoorMode()` respects it;
   `false` calls `enableShadows()`. Hysteresis: switch back on at `direct >= 0.05`, so a transition does not flap.
   Transitions take hours of game time (`Transition_Delta`), so the switch happens at most a few times an hour.
5. **O4, cloud shadows** (`sky.cpp` and a new `files/shaders/lib/sky/cloudshadow.glsl`):
   - `SkyManager` exposes the current and next cloud textures, `mCloudBlendFactor` and `mCloudAnimationTimer`.
     `RenderingManager` binds the two textures on a free unit of the scene root (check the unit against the shadow
     maps' and the terrain's blend maps; `Shader::ShaderManager`'s reserved units) with `cloudShadowA`,
     `cloudShadowB`, `cloudBlend`, `cloudScroll`, `sunDirWorld`.
   - `cloudshadow.glsl`: `float cloudShadow(vec3 worldPos)` returns `1 - 0.5 * smoothstep(0.6, 0.95, mix(a, b,
     cloudBlend))` with the two alphas sampled at `(worldPos.xy + sunDirWorld.xy / max(sunDirWorld.z, 0.2) * 6000.0) /
     16384.0 + cloudScroll`, a mip bias of +2 (soft edges, cheap), and 1.0 under `!@cloudShadows`. The world position
     comes from the existing `passViewPos` and the inverse view matrix, or a new varying on terrain and objects.
   - Define `@cloudShadows` from `[Shaders] cloud shadows`, the page: mid and high on; low off.
   - Interiors: the uniform `cloudShadowStrength` is 0.
6. **WebGPU.** Add `weatherLight` and `cloudShadows` to the WG5 corpus variants in `wasm-build/webgpu/permutations.mjs`
   for objects, terrain and groundcover; the two cloud textures are ordinary 2D textures (RGBA8, mips built at upload).
   O2 needs nothing: the dummy shadow state is what WebGPU already gets indoors.
7. **Page switches** (`play/index.html`): `?wxlight=0` (O1 and O2 off), `?cloudshadow=0` (O4 off), for the A/B frames.
8. **Test.**
   - s1280 (`s1280-visual-drawup.mjs`) forces Clear in every region (`forceWeather(ctx, c, REGIONS, CLEAR)`). Add a
     `DRAWUP_WEATHER` env (a weather id, `core.weather.records` order: 1 Cloudy, 2 Foggy, 3 Overcast, 4 Rain,
     5 Thunderstorm, 6 Ashstorm) used in place of `CLEAR`, and the noon hour only.
   - Frames: `seyda-street`, `isles-fields`, `balmora-street` and the `isles-tree` pose (terrain note) at noon, with
     `DRAWUP_WEATHER=3` (Overcast) and `=1` (Cloudy), each with `?wxlight=0` and with the change.
     - Overcast, change on: no shadow map edges anywhere; a wall facing away from the sun within 1.3x of a wall
       facing it; the mean luma of the open ground within 15% of `?wxlight=0`.
     - Cloudy, change on: at least one cloud-shadow edge crossing the land in a 20 s still (the patch moves between
       the first and the last frame); with `?cloudshadow=0` identical to today.
     - Clear: identical pixels with and without (`d = 1`, Clear's alpha never reaches the smoothstep).
   - O2: s989 `MEASURE_AB_QUERY` in Overcast at `isles-fields` with and without `?wxlight=0`: the frame p50 drops by
     the shadow pass, and the telemetry's draw count drops by the casters.
   - Unit: a host test of the hysteresis (a scripted `direct` sequence 1, 0.04, 0.01, 0.03, 0.06: off at 0.01, back
     on at 0.06, never flapping).
9. **Cost per tier** (reference iGPU, 1080p).
   - Low: shadows are terrain and actor only (`archive/shadows-reach-softness.md`); O1 costs about 6 ALU per lit pixel
     (under 0.05 ms); O2 saves the low tier's shadow pass in a third of the weather time. No O4.
   - Mid and high: O1 as low; O2 saves the full cascade pass (the cull and draw of every caster in two cascades) in 35%
     of the time, to be measured with s989 (`&noshadow=1` gives the upper bound); O4 adds two bilinear samples per
     lit pixel at a +2 mip bias, about 0.05-0.1 ms at 1080p, and no memory (the textures are already resident for the
     sky).
   - WebGPU: the same, plus two corpus variants.
   - Licences: none involved. It is our own change to GPL-3.0 code and uses the player's own cloud textures, already
     loaded for the sky.
10. **Order.** O1 and O2 go together into bake E (free realism) in `order-of-work-top10-realism.md`: they are cheap
    and pay for themselves. O4 follows on mid and high once OT3-1109's eye adaptation exists, because it changes a
    Cloudy day's mean exposure by about 15%. Judge `s` on the Cloudy frames before it goes on by default.
