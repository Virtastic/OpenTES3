# A sky that scatters light, painted with Morrowind's own weather colours

Area: realism track R8 (sky and clouds). Priority: **P2** for S1-S3 (all tiers, a few ALU on sky pixels), **P3** for
S4 (cloud parallax, already in OT3-1141). Goes with OT3-1141 (horizon scattering tint and cloud parallax), OT3-1104
(dither: the sky is where banding shows first), OT3-1110 (HDR), OT3-1115 (god rays). This note pins down how the sky
is drawn today and gives a per-pixel model whose colours all come from the weather table, so ash storms stay red and
the Clear sunrise keeps its peach horizon. Researched 2026-12-01 (fourth standing agent) from `sky.frag`, `sky.cpp`,
`skyutil.cpp` and the weather fallback values in `fsroot/openmw.cfg`.

## Today (code read)

- **The atmosphere is a cylinder with two colours.** `SkyManager::create` loads the atmosphere mesh
  (`apps/openmw/mwrender/sky.cpp:300`) and `ModVertexAlphaVisitor::Atmosphere` gives its top row alpha 1 and its bottom
  row alpha 0 (`skyutil.cpp:1332-1336`). `sky.frag` paints it with one colour, the weather's sky colour
  (`paintAtmosphere`: `color = skyMaterialEmission; color.a *= passColor.a`), over the clear colour, which is the
  weather's fog colour. So the sky is **a linear blend from the fog colour at the cylinder's foot to the sky colour at
  its top, the same all the way round.**
- **No sun side.** At sunrise the horizon under the sun and the horizon behind the player are the same colour. The
  only sun-side light is the sun disc and its glare (OT3-925's sun glare, `paintSunglare`).
- **Clouds** take the sky colour as a multiply (`paintClouds`: `color.xyz * skyMaterialEmission.xyz`) and fade into the
  fog colour on their two bottom rows (`skyutil.cpp:1338-1346`); they are never brighter toward the sun.
- **The weather table** (Morrowind.ini fallback values, `fsroot/openmw.cfg`), sky (zenith) and fog (horizon), 0-255:

| weather | sky sunrise | sky day | sky sunset | sky night | fog sunrise | fog day | fog sunset |
|---|---|---|---|---|---|---|---|
| Clear | 117,141,164 | 95,135,203 | 56,89,129 | 9,10,11 | **255,189,157** | 206,227,255 | **255,189,157** |
| Foggy | 197,190,180 | 184,211,228 | 142,159,176 | 18,23,28 | 173,164,148 | 150,187,209 | 113,135,157 |
| Overcast | 91,99,106 | 143,146,149 | 108,115,121 | 19,22,25 | = sky | = sky | = sky |
| Rain | 71,74,75 | 116,120,122 | 73,73,73 | 24,25,26 | = sky | = sky | = sky |
| Ashstorm | 91,56,51 | 124,73,58 | 106,55,40 | 20,21,22 | = sky | = sky | = sky |
| Blight | 90,35,35 | 90,35,35 | 92,33,33 | 44,14,14 | 90,35,35 | 128,19,19 | 92,33,33 |
| Snow | 106,91,91 | 153,158,166 | 96,115,134 | 31,35,39 | = sky | = sky | = sky |

  The art is already there: Clear has a deep blue zenith over a peach dawn horizon; overcast, rain, ash and snow
  have one flat colour. What is missing is **shape**: brighter near the horizon in a curve rather than a line, warmer
  toward the sun, and clouds that catch the low sun.

## Proposal

**S1. A per-pixel gradient instead of the cylinder's linear blend.** Pass the dome direction to the fragment shader
and blend `fog -> sky` by `pow(smoothstep(0, 0.5, dir.z), 0.6)`: the horizon band stays bright for the first 10-15
degrees and then gives way to the zenith colour quickly, as a real sky does, with no dependence on the mesh's rows.
The two colours are the weather's own; overcast, rain, ash and snow (sky = fog) are unchanged by construction.

**S2. The sun side.** Add forward scattering around the sun: a Henyey-Greenstein lobe
`hg(cosTheta, g) = (1 - g^2) / (4 pi (1 + g^2 - 2 g cosTheta)^1.5)` with `g = 0.75`, normalised to 1 at the sun,
times the weather's **fog sunrise/sunset colour** (Clear's 255,189,157), times `(1 - dir.z)` (strongest along the
horizon), times the sun's visibility (the glare's own occlusion and weather factor) and a time-of-day weight (1 at
sunrise and sunset, 0.3 by day, 0 at night). The opposite horizon is darkened by up to 10% and cooled toward the sky
colour. At dawn the sky under the sun glows peach and the far side stays blue; by day a faint white halo sits round
the sun; in overcast weather the sun's visibility is low and nothing changes.

**S3. Silver linings.** In `paintClouds`, add `hg * sunColour * (1 - cloudAlpha)^2 * 0.6`: thin cloud edges toward the
sun glow, thick cores stay dark. A low sun behind clouds then reads as light through vapour instead of a grey sheet.
Ashstorm and Blight cloud textures are dense, so their look barely changes.

**S4. Parallax (OT3-1141, unchanged):** a second scrolled cloud layer on high.

Together S1-S3 move the sky from two flat colours to an atmosphere, with no new data: every colour is one Bethesda
picked for that weather and hour.

## How-to

Files: `fsroot/resources/shaders/compatibility/sky.vert` and `sky.frag` (and the `openmw/files/shaders/` mirrors),
`openmw/apps/openmw/mwrender/sky.cpp` (`setSunDirection` `:901`, `SkyManager::update` `:548`, the atmosphere and cloud
updaters), `openmw/apps/openmw/mwrender/skyutil.cpp` (`AtmosphereUpdater`, `CloudUpdater`), the weather code that
already sets the fog colour and sun visibility (`apps/openmw/mwworld/weather.cpp`), `wasm-build/webgpu/permutations.mjs`
(the sky program), `play/index.html`.

1. **Varying.** `sky.vert`: `varying vec3 skyDir = normalize(gl_Vertex.xyz);` (the dome and the cloud mesh are
   centred on the camera; check the atmosphere mesh's up axis is +z by drawing `skyDir.z` as colour once with
   `?skydebug=1`).
2. **Uniforms**, on the sky root state set, set every frame in `SkyManager::update` from what the weather manager
   already hands the sky: `skySunDir` (vec3, from `setSunDirection`), `skyHorizonColour` (the fog colour the clear
   colour uses), `skySunGlow` (the weather's fog sunrise or sunset colour, by which half of the day it is),
   `skySunVis` (the glare's visibility times the weather's glare factor), `skyGlowWeight` (1 at sunrise/sunset, 0.3 by
   day, 0 at night, from the same hour fractions `weather.cpp` uses for its colour interpolation).
3. **`paintAtmosphere` (S1, S2)**, under `@webSkyScatter`:
   `float h = max(skyDir.z, 0.0); vec3 c = mix(skyHorizonColour.rgb, skyMaterialEmission.rgb, pow(smoothstep(0.0, 0.5,
   h), 0.6)); float mu = dot(skyDir, skySunDir); c += skySunGlow.rgb * hgNorm(mu, 0.75) * (1.0 - h) * skySunVis *
   skyGlowWeight; c *= mix(1.0, 0.9, max(-mu, 0.0) * (1.0 - h)); color = vec4(c, passColor.a > 0.0 ? 1.0 :
   passColor.a);` (the cylinder's alpha is no longer the gradient, so the pass draws opaque where the mesh is).
   `hgNorm` divides by its value at `mu = 1`.
4. **`paintClouds` (S3)**: after the existing tint, `color.rgb += skySunGlow.rgb * hgNorm(dot(skyDir, skySunDir), 0.75)
   * pow(1.0 - texAlpha, 2.0) * 0.6 * skySunVis * skyGlowWeight;` with `texAlpha` the texture's alpha before the row
   fade.
5. **Night.** `skyGlowWeight` is 0, so S2 and S3 vanish and the stars pass is untouched; S1 still shapes the night
   gradient between the two night colours.
6. **Banding.** Sky gradients are the first place 8-bit banding shows; land OT3-1104's dither first, or add a
   +-0.5/255 dither at the end of `paintAtmosphere` (`fract(sin(dot(gl_FragCoord.xy, ...)))`).
7. **Settings.** `[Sky] web scattering = true` (all tiers: the sky is a few pixels of ALU); page `?skyscatter=0` for
   the A/B; the define added to the sky program in `permutations.mjs`, WGSL regenerated,
   `server/test/webgpu-wgsl.test.ts`.
8. **Frames.** s1000 on both renderers (its dawn, noon, dusk, night, rain and ash states: every state must stay within
   its own palette; ssim >= 0.80 between renderers); s990 `hill-sun` at hours 6, 8, 12, 18 and 20 in Clear and Foggy,
   `?skyscatter=0` against the default, looking toward and away from the sun; s1280's route for any pop when the
   weather changes (the uniforms follow the weather's own interpolation, so they cannot jump). Pass: the scenarios'
   checks; the look is the maintainer's call.

**Cost per tier:** about 25 ALU per sky pixel and 10 per cloud pixel, every tier (well under 0.05 ms at 1080p even on
an iGPU: the sky is one layer with no lighting). Memory: five uniforms. Download: 0. **Needs:** engine rebake (shaders
and `sky.cpp`/`skyutil.cpp`) and the WG5 regeneration; no peer rebuild.
