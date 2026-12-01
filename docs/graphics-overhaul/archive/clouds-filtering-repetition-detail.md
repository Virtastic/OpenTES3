# Clouds: sharp at the horizon, no visible tiling, detail overhead

Area: realism track R8 (sky and clouds). Priority: **P2** (C1 anisotropic filtering on the cloud layers: two lines,
no look risk), **P2** (C2 break the 4x tiling at the horizon), **P3** (C3 overhead detail: bicubic alpha and an
eroded edge). Goes with `sky-scattering-from-weather-colours.md` (S1-S3 colour, S4 = OT3-1141 parallax), OT3-1104
(dither), OT3-1070 (mipmaps). Researched 2026-12-01 (seventh standing agent) from `sky.cpp`, `skyutil.cpp`,
`sky.vert`/`sky.frag`, `scenemanager.cpp`, the WebGPU upload planner (`wasm-build/webgpu/scene_logic.cpp`) and a
read-only scan of the retail BSAs (DDS headers and the `sky_clouds_01.nif` dome, parsed in the scratchpad; nothing
copied, nothing written to the repo). Answers queue item 2 of pass 9 ("the sky textures without mips").

## Today (code read and measured)

**The sky textures are not on OT3-1070's list, and do not need to be.** The 11 cloud layers (`tx_sky_clear`,
`_cloudy`, `_foggy`, `_overcast`, `_rainy`, `_stormy`, `_thunder`, `_ashstorm`, `_blight`, Bloodmoon's
`tx_bm_sky_snow` and `_blizzard`) are 512 x 512 **uncompressed A8R8G8B8** with no stored mips (1 MB each); so are
Bloodmoon's three nebulae (`tx_stars_nebula*_02`, 128 px), the sun (`tx_sun_05`, 128) and the sun flash
(`tx_sun_flash_grey_05`, 256). Uncompressed data gets a full chain on both renderers: WebGL2 runs `glGenerateMipmap`
on RGBA8 (OSG's default `LINEAR_MIPMAP_LINEAR` min filter asks for it), and WebGPU's planner sets
`generateMips = wantsMips && !imageHasMips` for 8-bit data (`scene_logic.cpp:776, :799`) and builds the chain on the
CPU. OT3-1070's list (31 world textures after `ddefbcb03`'s recount, not the first note's ~137) is the **compressed** textures without mips, where WebGL2 cannot generate a chain; the sky's
moons, stars and constellations are compressed but carry full chains. The one weather texture on OT3-1070's list is
Bloodmoon's snow particle `tx_bm_snowflakes_01` (DXT3 256 px, one level, used by `snow.nif`, `blizzard.nif` and
`bm_snow_01.nif`): small flakes seen far away sample a 256 px texture at LINEAR, so they sparkle; OT3-1070's fix
covers it with no extra work.

**But the clouds get no anisotropic filtering.** `SkyManager::updateWeather` makes each cloud texture at run time,
`new osg::Texture2D(getImage(...))` with only its wrap set (`sky.cpp:776-779` and `:799-802`), and hands it to the
`CloudUpdater`. Textures loaded with a NIF pass through `SetFilterSettingsVisitor`, which sets the game's
`anisotropy = 16` (`play/index.html`, every tier); these two never do, so they keep OSG's default `maxAnisotropy` 1:
plain trilinear.

**The dome, measured.** `sky_clouds_01.nif` is one shape, 65 vertices, 112 triangles: a 16-sided dome in five rings,
radius 1000 at z 100 (5.7 degrees above the horizon from the dome's centre) rising to z 306.7 at the zenith. Its UVs
are a **planar top-down projection**: `u = 0.0025 x + 2.5`, `v = -0.0025 y - 1.5` (fit residual 0.016), so one tile of
the 512 px texture covers 400 units and the dome spans **5 x 5 tiles**. Texels per degree seen from the centre
(pointwise over every triangle; a 1080p screen at the game's 60-degree vertical field of view has 18 px per degree):

| elevation | texels per degree, major / minor axis | ratio | mip level, trilinear | with 16x anisotropy |
|---|---|---|---|---|
| 5-6 deg (the rim) | 52.7 / 22.2 | 2.4 | 1.6 | 0.3 |
| 7-9 deg | 41-45 / 20 | 2.1-2.2 | 1.2-1.3 | 0.1-0.2 |
| 10-15 deg | 28-35 / 16-18 | 1.8-1.9 | 0.6-1.0 | 0 |
| 20 deg | 22.7 / 13.6 | 1.7 | 0.3 | 0 |
| 30 deg | 15.7 / 10.9 | 1.4 | 0 (magnified) | 0 |
| 45-80 deg (overhead) | 10.5 to 6.9 / 8.8 to 6.8 | 1.0-1.2 | 0 (**magnified 1.7-2.6x**) | 0 |

What that means on screen:

- **The horizon band (5-12 degrees) is blurred by one to one and a half mip levels** for want of anisotropy: the
  clouds that pile up toward the horizon, where a player's eye rests when walking, are drawn from the 256 or 128 px
  level instead of the 512 px one. With 16x anisotropy they sample level 0-0.3, about twice as sharp.
- **Overhead the texture is magnified about 2.5x.** One tile spans `2 atan(200 / 306.7)` = 66 degrees of sky at the
  zenith, so a 512 px texture gives 7 texels per degree against 18 screen pixels: cloud edges overhead are soft
  bilinear blobs, and the bilinear filter's diamond pattern shows in the alpha edges on a large screen.
- **The tiling shows at the horizon.** The rim at 1000 units is a circle of 6,283 units, 15.7 tiles round. The game's
  horizontal field of view at 16:9 is about 91 degrees, so a view along the horizon holds about **4 copies of the same
  cloud pattern side by side**, scrolling in step (the scroll is one shared V offset, `sky.cpp:568-577`:
  `cloudSpeed / 400` tiles per second, wrapped at 4). Overhead a view holds about 1.5 tiles, so the repeat is a
  horizon problem.
- Scroll speed is already plausible: Clear's 1.25 gives 1.25 units per second at about 300 units' height, 0.23
  degrees per second overhead, close to real cumulus at 2 km in a 10 m/s wind (0.29 degrees per second); ash storms
  (7) and blight (9) are fast, as storms are.

## Proposal

**C1 (P2). Anisotropic filtering on the two cloud textures.** Call the scene manager's existing
`applyFilterSettings(tex)` (`scenemanager.cpp:1152`: min and mag filter and `maxAnisotropy` from the settings, the
same as every NIF texture) on each cloud texture before `setTexture`. The horizon band then samples level 0-0.3
instead of 1.2-1.6. **Look:** the far clouds keep their painted wisps; nothing else changes. **Cost:** anisotropic
taps on the horizon band only (the ratio is 2.4 at most, so a 16x filter takes 2-3 taps there and 1 elsewhere): under
0.05 ms at 1080p on an integrated GPU. **Risk:** none found; WebGPU's `samplerFor` already maps `maxAnisotropy` when
the three filters are linear, which the trilinear default is.

**C2 (P2). A second, rotated sample to break the tiling.** In `paintClouds`, sample the same texture a second time
at `uv2 = R(37 deg) x uv x 0.61 + offset`, scrolled at 0.8x the first layer's speed along a direction 15 degrees off
it, and combine the two alphas as `a = mix(a1, max(a1, a2), 0.35)` with the colour from the stronger sample. A
rotation that is not a multiple of 90 degrees and a scale that is not a simple fraction make the combined pattern
aperiodic over the dome; the main layer still dominates, so each weather's clouds keep their shapes, but the 4
identical copies along the horizon become 4 different skies. The slower second sample also gives a weak parallax at
no geometry cost, which S4 (OT3-1141, a second dome at another height) can replace on the high tier. **Cost:** one
more texture sample on cloud pixels: about 0.02-0.05 ms at 1080p. **Risk:** more cloud cover (max of two alphas): the
0.35 weight keeps the mean alpha within about 5% of today's; judge on Clear (the sparsest layer) and Overcast (where
the repeat is least visible and coverage matters most).

**C3 (P3). Detail overhead.** Two changes in the same function, high tier only:

1. **Bicubic alpha.** Sample the cloud alpha with a B-spline built from 4 bilinear taps (the standard "fast bicubic"
   that offsets the taps by the B-spline weights). At 2.5x magnification bilinear's diamonds and kinked edges become
   smooth curves. Colour stays bilinear (one more tap would buy nothing visible).
2. **Eroded edges.** Multiply the alpha's edge band (alpha 0.1-0.7) by a two-octave value noise at 4x and 8x the
   texture frequency, scrolled with the layer: `a = a x mix(1, n, 0.5 x edge)`. The cores stay as painted, the edges
   break into wisps, which reads as vapour rather than a scaled-up picture. The noise is a 64 x 64 R8 tiling texture
   **generated at startup** (a seeded value noise in C++: 4 KB, no download, no licence), bound on unit 1 for the
   cloud pass only.

**Cost:** C3 adds 3 taps and a few ALU on cloud pixels (0.05-0.1 ms at 1080p); 4 KB of GPU memory. **Risk:** the
eroded edges change the art of the thick weathers: limit to alpha's edge band, and leave Ashstorm and Blight (dense
by design) at weight 0.25.

**Not proposed:** higher-resolution cloud textures (the retail ones are the art; an upscale of 11 x 1 MB files is
R6's job, OT3-1158, and would not remove the tiling), volumetric clouds (ray-marched clouds cost 1-3 ms on a desktop
GPU, out of the browser budget for every tier, and would replace Morrowind's painted skies).

## How-to

Order: C1 any time (alone it is one engine rebake); C2 with S1-S3 of the sky note (one sky shader change, one WG
regeneration); C3 after C2, behind the high tier.

### H1: C1, anisotropy on the cloud layers

File `apps/openmw/mwrender/sky.cpp`, `SkyManager::updateWeather`: after each of the two
`cloudTex->setWrap(osg::Texture::WRAP_T, osg::Texture::REPEAT);` lines (`:779` and `:802`), add
`mSceneManager->applyFilterSettings(cloudTex);`. `SkyManager` already holds `mSceneManager`
(`Resource::SceneManager*`), and `applyFilterSettings` is public (`scenemanager.hpp:208`). Nothing else: the
settings change path (`RenderingManager::updateTextureFiltering`, `renderingmanager.cpp:1295`) does not reach these
textures, but the next weather change rebuilds them with the new values.

### H2: C2, the second sample

Files `files/shaders/compatibility/sky.vert` and `sky.frag` (and the copies under `fsroot/resources/shaders/compatibility/`).

1. `sky.vert`: a second varying `diffuseMapUV2`; under `pass == PASS_CLOUDS`:
   `vec2 base = gl_MultiTexCoord0.xy; diffuseMapUV2 = mat2(0.487, 0.367, -0.367, 0.487) * base + cloudScroll2;`
   (`0.61 x (cos 37, sin 37)`), where `cloudScroll2` is a new `vec2` uniform.
2. `sky.frag` `paintClouds`: `vec4 c1 = texture2D(diffuseMap, diffuseMapUV); vec4 c2 = texture2D(diffuseMap,
   diffuseMapUV2); float a = mix(c1.a, max(c1.a, c2.a), cloudBreakup); color = vec4(c2.a > c1.a ? mix(c1.rgb, c2.rgb,
   cloudBreakup) : c1.rgb, a);` then the existing opacity, emission and fog lines. New uniform `float cloudBreakup`
   (0 = today's look).
3. `skyutil.cpp`, `CloudUpdater`: `setDefaults` adds the two uniforms (`cloudScroll2` (0,0), `cloudBreakup` 0);
   `setTextureCoord(timer)` also sets `cloudScroll2 = 0.8 x timer x (sin 15, cos 15)` scaled into the second sample's
   UV space (`x 0.61`). On the web the scroll already travels as `osg_TextureMatrix0` (OT3-923); the new uniform rides
   the same state set, so both renderers see it.
4. `sky.cpp`: set `cloudBreakup` from a new `[Shaders] web cloud breakup` float (`components/settings/categories/shaders.hpp`,
   default 0 in `files/settings-default.cfg`); page TIER table (`play/index.html`, the tier block near `:2982`) low 0,
   mid and high 0.35; `?cloudbreak=X` overrides (A/B switch in `wasm-build/look-ab.mjs` `SETTING_OF`, pinned by
   `server/test/lookab.test.ts`).
5. WebGPU: the sky shaders are permutations of their own (`wasm-build/webgpu/permutations.mjs`, the sky entries; the
   clouds' texture-matrix note at `:147`); no new define, so regenerate only:
   `bash wasm-build/webgpu/fetch-shader-tools.sh && node wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs`,
   then `server/test/webgpu-wgsl.test.ts` (the reflection must show the two new uniforms in the sky block).

### H3: C3, bicubic alpha and eroded edges

1. `skyutil.cpp`: a static `makeCloudNoise()` that fills a 64 x 64 `GL_R8`/`GL_RED` image with seeded value noise
   (bilinear-interpolated lattice at period 8, so it tiles), `WRAP REPEAT`, trilinear, passed through
   `applyFilterSettings`; `CloudUpdater::setDefaults` binds it on unit 1 with a `cloudNoise` sampler uniform. On
   WebGL2 an R8 texture needs `GL_R8` internal format with `GL_RED` (GLES3 core); WebGPU's planner expands L and R
   bytes to `rgba8unorm` already (the WEBGPU.md texture table, "RGB, BGR, L, LA, A bytes").
2. `sky.frag`, under a define `@cloudDetail` (shader manager define, default 0): replace the alpha tap with the
   4-tap B-spline (`textureSize` is GLSL 1.30; under `#version 120` pass `cloudTexSize` as a uniform, 512), and after
   it `float edge = smoothstep(0.1, 0.4, a) * (1.0 - smoothstep(0.4, 0.7, a)); float n = 0.65 *
   texture2D(cloudNoise, uv * 4.0).r + 0.35 * texture2D(cloudNoise, uv * 8.0).r; a *= mix(1.0, n * 1.4, cloudErode * edge);`
   with `cloudErode` 0.5 (0.25 when the weather is Ashstorm or Blight, set from `sky.cpp` with the weather).
3. Settings `[Shaders] web cloud detail` (0/1), high tier 1; `?clouddetail=0|1`; the WebGPU permutation list gains
   `cloudDetail` 0-1 for the sky shader, then the regeneration above.

### Test

- Unit: `server/test/webgpu-wgsl.test.ts` after each WG regeneration; `server/test/lookab.test.ts` for the new
  switches. C3's noise generator: a gtest in `apps/components_tests/` that checks the 64 x 64 image tiles (row 0
  equals the wrap of row 63 to within one step of the lattice) and its mean is 0.5 +/- 0.05.
- Frames: an s990 look ticket (`MEASURE_ON=1 MEASURE_LOOK_TICKETS=<id> SCENARIOS="s990"`) on the Seyda Neen vista of
  s988, Clear weather at 10:00, three poses: the camera level on the horizon (C1: the mean absolute Laplacian of the
  sky crop at 5-12 degrees rises by at least 1.5x with C1 on; C2: the autocorrelation of the horizon crop along x at
  the tile period, about a quarter of the frame width, drops from near 1 to under 0.6), pitched 70 degrees up (C3: no
  change at `?clouddetail=0`; edges show wisps at 1), and the same three under Overcast and Ashstorm (coverage: mean
  cloud alpha within 5% of `?cloudbreak=0`). s989 `HARNESS_RENDERER=both` for parity and the frame-time delta.
  s1280's night stills must not change (clouds are dark at night; the check is that the breakup does not brighten
  them).

**Cost per tier:** low: C1 only (anisotropic taps on the horizon band, under 0.05 ms). Mid: C1 + C2 (about 0.1 ms
in all at 1080p). High: C1 + C2 + C3 (about 0.2 ms; 4 KB of noise texture). Download 0 on every tier (the noise is
generated, the clouds are the player's own). **Needs:** an engine rebake for each step; WG regeneration for C2 and
C3; no peer rebuild (the sim peer draws no sky).
