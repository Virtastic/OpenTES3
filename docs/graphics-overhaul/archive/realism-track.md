# The realism track: Morrowind's art direction, rendered more like a modern game

Area: realism (cross-cutting). Maintainer's direction, 2026-12-01: the overhaul should also make
the game look **more realistic**, not only cleaner and faster, while Morrowind's architecture,
palette and mood stay recognisable. This note ranks the realism items, gives each one's budget per
tier, and lists what upstream OpenMW and the community already have that could be ported, with
licences. Notes only. Licence lines marked "(prior note)" come from `upstream-openmw-community.md`
and were not re-read in this pass.

## Ground rules

- **Order matters.** Realism features multiply each other's flaws: SSAO on aliased edges shimmers,
  HDR on an 8-bit scene bands, normal maps without mipmaps sparkle. So the realism track starts
  *after* (or with) the clean-up items it depends on: the AA pass (OT3-1068), the float scene
  target or dither (`post-tonemap-bloom-grading.md`), the missing mipmaps (OT3-1070).
- **Tiers** (the page's TIER table, `perf-low-tier-laptops.md`): **low** and integrated GPUs get
  the dependencies only; **mid** gets the cheap screen-space items at reduced resolution; **high**
  gets the full set. Budgets below are GPU time at 1080p on a mid-range discrete GPU unless said.
- **Both renderers:** shader-only items reach WebGPU through the WG5 bake; WebGPU-only items
  (compute) wait for WebGPU to match WebGL2's frame time (`renderer-webgpu-webgl2.md`).
- **Multiplayer:** every item here is per-client rendering; the peer renders nothing. The only
  multiplayer constraint is assets: everything a client loads must come from the player's own data,
  be built in the browser, or be served to verified owners like the retail files.

## Ranked realism items

| # | item | look gain | low | mid | high | effort | note |
|---|---|---|---|---|---|---|---|
| R1 | **HDR scene + filmic tone map** (and later eye adaptation) | high: bright sun, deep shade, no clipped roofs | RGBA8 + dither, shoulder curve only | RGBA16F, filmic curve | RGBA16F, filmic, eye adaptation | M | `post-tonemap-bloom-grading.md` |
| R2 | **SSAO/GTAO + soft contact shadows** | high: objects sit on the ground, interiors get depth | off | half-res SSAO (~1 ms) | half-res GTAO (~1.5-2 ms) + PCF soft shadows | M | `post-ssao-sharpen.md`, `shadows-reach-softness.md` |
| R3 | **Aerial perspective, height fog and god rays** | high outdoors: distance reads as air | aerial tint only (free) | + height fog | + screen-space sun shafts (~0.5-1 ms) | S-M | `lighting-fog-view-distance.md` |
| R4 | **Water: reflections, shore foam, depth colour** | high near coasts (Seyda Neen, Vivec) | sky-only (today) | + shore foam and depth tint (free) | + terrain/statics reflection or SSR (~1.5-3 ms) | S-M | `water-reflection-shore.md` |
| R5 | **Normal and specular maps, roughness-like gloss** | high on stone, metal, wood up close | off | on, generated in the browser | on | M-L | below |
| R6 | **Higher-resolution textures** | high up close | vanilla | 2x | 2-4x | L + legal | below |
| R7 | **Skin and hair shading** | medium (faces in dialogue) | vanilla | wrap lighting | + hair anisotropic spec | S-M | `actors-npc-draws-skinning.md` |
| R8 | **Sky and clouds** | medium | vanilla | + horizon scattering tint | + 2-layer parallax clouds | M | `sky-weather-sunglare-particles.md` |
| R9 | **Grass and groundcover density** | high in the Ascadian Isles, low elsewhere | none | sparse | dense near the player | M + assets | `meshes-distant-land-objects.md` |

## R1: HDR and a filmic tone map

- **Now:** LDR (`Tex_Scene` RGBA8), gamma 1.2 as a post `pow`, no tone map; eye adaptation exists
  upstream (`LuminanceCalculator`) but the web gates its float targets.
- **Do:** RGBA16F scene where `EXT_color_buffer_float` (99.99% of Windows WebGL2), a filmic curve
  (ACES-fitted or AgX-style, our own code) in `adjustments.omwfx`, an exposure that follows the
  weather's sun colour, then eye adaptation between interiors and exteriors with a slow rate and
  clamped range so a dark Daedric shrine stays dark. With HDR, `clamp lighting = false` (already the
  web's) gives real headroom to lamps and the sun.
- **Port:** wareya's `war_adjustments` (Apache-2.0, prior note) has tone curves; upstream's
  luminance path is GPL like the engine. vtastek/glassmancody's `hdr` (no licence stated: ask).
- **Budget:** +8 MB at 1080p; +0.2-0.5 ms bandwidth on iGPUs. Keep low on RGBA8 + dither.

## R2: ambient occlusion and contact shadows

- **Now:** no AO; one shadow map with a single bilinear tap (hard edges); no normals buffer on the
  web (pass normals off: they broke the indexed-blend MRT, `sky-weather-sunglare-particles.md`).
- **Do:** depth-only GTAO at half resolution (normals reconstructed from depth), bilateral upsample,
  applied to ambient only (not to the sun, which has shadows). Contact shadows: a short screen-space
  ray march toward the sun for the last 1-2 m (fixes the "floating feet" and thin objects the
  shadow map misses). Soft PCF (4 rotated taps) on the shadow map.
- **Port:** zesterer `openmw-ssao` (licence unverified, prior note), vtastek `ssao_hq` (no licence
  stated, GLSL 1.x), MGE XE's SSAO (HLSL; idea only). Cleanest is our own GTAO from the published
  algorithm (Jimenez et al. 2016).
- **Budget:** mid half-res SSAO ~1 ms; high GTAO ~1.5-2 ms; contact shadows ~0.3-0.5 ms.

## R3: aerial perspective, height fog, god rays

- **Now:** one-colour distance fog, radial, clipped to the view distance (OT3-958 decided the
  reference); no height term; the sun glare exists (OT3-925).
- **Do:** (a) aerial perspective: desaturate and tint toward the horizon colour over the far half
  of the vista (shader only, free); (b) height fog: exponential density by world height, so valleys
  (the Bitter Coast swamps, the Foyada) hold mist at dawn and in Foggy weather; (c) god rays: a
  screen-space radial blur from the sun's screen position over the sky/depth mask (upstream 0.51's
  OMWFX sunlight direction and "sunrays able to disable the built-in glare" make this an omwfx
  pass).
- **Port:** zesterer's Volumetric Clouds and mist (no LICENSE file; the README welcomes modpacks if
  notified: ask; too heavy for the web as is, prior note); vtastek `godrays` (no licence stated);
  MGE XE's sunshafts and distant fog (idea only).
- **Budget:** (a)(b) free; (c) ~0.5-1 ms at half res, high only.

## R4: realistic water

- **Now:** shader water with refraction, sky-only reflections (OT3-957, judged on a broken clip
  plane, OT3-1016), shore depth fixed by OT3-1014.
- **Do:** depth-coloured absorption (turquoise shallows to dark depths, by the refraction depth),
  a foam band where the depth is small, normal-mapped Fresnel; terrain/statics reflection on high
  with a short reflection distance, or SSR with the sky as fallback.
- **Port:** wareya's SSR water (Apache-2.0, prior note) is the closest permissive code; upstream
  0.52 water has shore fade (GPL, already in the tree).
- **Budget:** foam and depth colour free; reflection +1.5-3 ms CPU or SSR ~1-2 ms GPU.

## R5: normal, specular and gloss maps without hosting packs

- **Now:** the engine auto-loads `_n`, `_nh` and `_spec` maps (`auto use object/terrain
  normal/specular maps = true`) but the retail data has none, so nothing changes. OpenMW has no
  roughness/metalness workflow; its specular is Blinn-Phong with a shininess, and `_spec` alpha
  is used as the gloss term.
- **The licence problem:** no hostable normal-map pack exists ("Morrowind AIO normalmaps for
  OpenMW" is built from Intelligent Textures, which forbids uploads; `meshes-mop-served-mod.md`).
- **The browser route:** generate them on the client from the player's own textures, once, cached
  (OPFS/IndexedDB): a height estimate from luminance, Sobel to normals, a gloss estimate from local
  contrast, with per-material rules (stone and metal strong, cloth weak, skin off). This is the
  classic "crazybump" approach; quality is below hand-made maps but it is licence-clean (nothing
  leaves the player's machine) and works on every texture. Costs: a one-off job per texture (a few
  ms of wasm or a WebGPU compute pass each; ~6300 textures in the background), GPU memory about x2
  for textured objects, the per-pixel normal-mapping cost (small). Tier: mid and high.
- **PBR proper** (metal/roughness) would need a new lighting model in `lighting_fragment_impl.glsl`
  for both renderers; it changes every surface's look. Recommendation: stay Blinn-Phong with
  generated normal and gloss, which gets most of the realism of wet stone and polished metal with
  the vanilla palette intact.

## R6: higher-resolution textures

- **Hosting a pack:** none found allows re-hosting (MET, Intelligent Textures, Normal Maps for
  Morrowind all forbid uploads; prior note).
- **Upscaling ourselves:** every upscale is a derivative of Bethesda's textures. Two licence-clean
  routes on our side, both a maintainer and `docs/LEGAL.md` decision:
  1. *(Closed, pass 323: `docs/LEGAL.md` keeps upscaled textures bring-your-own for good; see `../textures-sharper-up-close.md`.)* **Upscale on the server and serve to verified owners only**, through the same ownership gate
     as the retail files (`mayServe`). Tools with clean licences: Real-ESRGAN's code and its own
     released models (BSD-3-Clause); avoid community models with non-commercial licences (several
     popular "4x" models are CC BY-NC-SA). Download: 4x the pixels is about 16x the bytes per
     texture before mip/compression choices; 2x is the realistic web budget (+3x bytes), streamed
     per file on first use.
  2. **Upscale in the browser** from the player's own data with a small model (an SRVGG-class
     "compact" network on WebGPU through ONNX Runtime Web), once, cached. Nothing derived ever leaves
     the player's machine; the cost is minutes of background compute after the first boot and GPU
     memory x4 per 2x texture. Tier: high, WebGPU-capable browsers.
- **Budget:** GPU memory is the limit: retail DDS is 155.6 MB; 2x everything is ~620 MB resident
  at most, which only the high tier (4 GB budget) can carry; mid would get 2x on terrain and
  architecture only.

## R7: skin and hair

- **Now:** 256 px DXT1 heads, 128 px hair, Blinn-Phong like everything else.
- **Do:** wrap lighting (cheap subsurface approximation: light wraps past the terminator with a warm
  tint) for skin; an anisotropic highlight along the hair cards' tangent (Kajiya-Kay style) for hair;
  both keyed by a material flag the engine sets on body-part and hair meshes. Faces read less like
  painted clay. AA is a precondition for hair.
- **Budget:** a few ALU on character pixels only; mid and high.

## R8: sky and clouds

- **Now:** vanilla sky meshes and cloud textures, blended into the far plane.
- **Do:** a horizon scattering tint that follows the sun (warm at dusk, cool at night) in the sky
  shader; on high, a second cloud layer scrolled at another speed for parallax. Volumetric clouds
  (zesterer) are out of budget on the web.
- **Budget:** free to ~0.3 ms.

## R9: grass and groundcover

- **Now:** none (retail has no groundcover; OpenMW's instanced groundcover needs a mod).
- **Do:** only with a groundcover mod whose licence allows re-hosting (Aesthesia, Remiros'
  Groundcover: check each page) served through the OT3-278 mod route, or our own procedural grass
  generated from the land textures (grass on `tx_bc_grass`-type layers, none on roads). Visual only,
  so the peer can skip it.
- **Budget:** instanced, but fill-heavy: high dense to ~30 m, mid sparse to ~15 m, low none.

## What it adds up to per tier (GPU, 1080p, after the dependencies)

| tier | realism items | extra GPU |
|---|---|---|
| low / iGPU | tone curve (RGBA8 + dither), aerial tint, water foam/depth colour | ~0.2 ms |
| mid | + RGBA16F filmic, half-res SSAO, height fog, generated normal maps, skin wrap | ~2-3 ms |
| high | + GTAO, contact shadows, soft PCF, god rays, eye adaptation, reflections/SSR, 2x textures, hair spec, cloud parallax, grass | ~5-8 ms |

The frame is CPU-bound today (`perf-cpu-draw-calls.md`), so on discrete GPUs most of this GPU
time is free until the draw-call work lands; on iGPUs it is not, which is why the low tier stops
at the free items.

## How-to

### Order of work

0. **Dependencies first** (their own notes' how-tos): the AA pass (OT3-1068, `post-antialiasing.md`), the scene dither
   or RGBA16F target (`post-tonemap-bloom-grading.md`), the mipmaps (OT3-1070, `textures-missing-mipmaps.md`).
1. **Free items, every tier:** R3a aerial tint, R4 depth colour and foam. Shader-only, one bake.
2. **R1** tone curve (all tiers) and float scene (mid/high). Every later item is judged on it.
3. **R2** AO and soft PCF, **R7** skin and hair: one bake together (scene-shader permutations, one WG5 regeneration).
4. **R3b/c** height fog and god rays, **R8** sky tint and cloud parallax.
5. **R5** generated normal and gloss maps (the largest look change: a maintainer look call on s990 stills first).
6. **R4** reflections on high (after OT3-1016's clip plane), **R9** groundcover (after a licence or a procedural
   generator), **R6** higher-resolution textures (after a `docs/LEGAL.md` decision).

Batch each step's items into one engine bake and one s990/s989 run ("fix everything first, then test once").

### Shared mechanics (used by every item below)

- **Per-tier settings** live in the page's TIER table (`play/index.html:2982`) and the settings block that follows it;
  each new key also gets a `?query` override in the page's existing style (`?vd=`, `?shadowres=`), which is the s990
  A/B switch. Engine keys are declared in `openmw/components/settings/categories/*.hpp` and defaulted in
  `openmw/files/settings-default.cfg` (web-only keys are named `web ...`, like `[Video] web sun glare`).
- **New post passes** are omwfx techniques in `openmw/files/data/shaders/` and `fsroot/resources/vfs/shaders/` (the
  copy the engine reads), added to the TIER's `chain` (`play/index.html:3278-3280`; `?ppchain=` overrides). Recipe,
  reserved-word guard and licence steps: `upstream-openmw-community.md` U2.
- **Scene shader changes** go in `fsroot/resources/shaders/` (and the `openmw/files/shaders/` mirror), then the WG5
  regeneration: `bash wasm-build/webgpu/fetch-shader-tools.sh && node wasm-build/webgpu/permutations.mjs && node
  wasm-build/webgpu/wgsl-bake.mjs` (new defines need entries in `wasm-build/webgpu/permutations.mjs`), then
  `server/test/webgpu-wgsl.test.ts` and `server/test/omwfxreserved.test.ts`.
- **A/B:** a ticket per item in `wasm-build/look-ab.mjs` TICKETS (switches in `SETTING_OF`, pinned by
  `server/test/lookab.test.ts`), run as `MEASURE_ON=1 MEASURE_LOOK_TICKETS=<id> SCENARIOS="s990"` on a TEST bake; s989
  `HARNESS_RENDERER=both` for renderer parity (ssim >= 0.80) and frame cost; s1280 for anything that could pump or pop
  while moving; s742 per tier for memory (end of tour within the tier budget). Which picture is better is the
  maintainer's call on the sheet; the scenarios fail only on broken shots, shader errors and budgets.

### R1: HDR scene, filmic curve, eye adaptation

Topic how-to: `post-tonemap-bloom-grading.md`. Files: `openmw/apps/openmw/mwrender/postprocessor.cpp:630`
(`textures[Tex_Scene]->setInternalFormat(GL_RGBA8)` on the web), `fsroot/resources/vfs/shaders/adjustments.omwfx`.

1. Scene format: `[Post Processing] web scene format = rgba8|rgba16f`; for `rgba16f` set `GL_RGBA16F` with source type
   `GL_HALF_FLOAT` (WebGL2 rejects RGBA16F with UNSIGNED_BYTE: `ripples.cpp:73-79` hit exactly that). The page already
   enables `EXT_color_buffer_float` (`play/index.html:477`).
2. `adjustments.omwfx`: after contrast, a filmic curve (our own ACES fit or AgX-style, `uniform_float uExposure`),
   exposure from `omw.sunColor`/`omw.isInterior`, then the +-0.5 LSB dither on the 8-bit output; gamma moves after the
   curve. Eye adaptation (high): `hdr = true;` in a technique block makes the post-processor compute average luminance
   (`postprocessor.cpp:776`, `LuminanceCalculator`); read it with `omw_GetEyeAdaptation()`, clamp to +-1 stop, slow rate.
3. Settings per tier: low `rgba8`, curve + dither, no adaptation; mid `rgba16f`, curve; high `rgba16f`, curve +
   adaptation (`?scenefmt=`, `?ppchain=`).
4. Test: s990 ticket (views inland, coast, hill-sun at hour 8, an interior door view) base vs curve; s992 night stills:
   the output levels 1-20 must all occur (8 are unused today); s1280 noon/night: no new `pumping` finding (adaptation
   must not pump on a turn).
Cost: low ~0.1 ms; mid/high +8 MB at 1080p, +0.2-0.5 ms bandwidth on iGPUs. Engine rebake (C++ + omwfx) + WG5.

### R2: GTAO/SSAO, contact shadows, soft PCF

Topic how-to: `post-ssao-sharpen.md`, `shadows-reach-softness.md`.

1. AO: `gtao.omwfx`, depth only (normals from `omw_GetWorldPosFromUV` derivatives: pass normals are off on the web),
   half resolution (`render_target` with `width_ratio = 0.5`, `components/fx/technique.cpp:308`), bilateral upsample,
   first in the chain. Post cannot split ambient from sun, so weight it by `1 - luminance` (lit pixels darken less) at
   strength ~0.6. Contact shadows (high): a 12-step screen-space march toward `omw.sunPos` over the last 1-2 m.
2. Soft PCF: `fsroot/resources/shaders/compatibility/shadows_fragment.glsl:38` takes one `shadow2DProj` tap; take 4
   rotated taps (a per-pixel rotation from `gl_FragCoord`) under a define `@shadowPcfTaps` added in
   `ShadowManager::getShadowDefines` (`components/sceneutil/shadow.cpp:169`) from `[Shadows] web pcf taps`.
3. Settings: low AO off, PCF 1; mid `ssao` (half-res, 8 samples), PCF 4; high `gtao` + contact shadows, PCF 4.
4. Test: s990 OT3-956 views (ground, street) with the new variants; s993 (shadow swim) must not get worse with PCF;
   s989 frame p50 within +1 ms (mid) / +2 ms (high).
Cost: mid ~1 ms, +2 MB; high ~2-2.5 ms, +4 MB; PCF ~0.2 ms. Engine rebake + WG5 (the shadow define touches every lit
permutation: expect a large corpus diff).

### R3: aerial perspective, height fog, god rays

Topic note: `lighting-fog-view-distance.md`.

1. `aerial.omwfx` (after AO): world position from depth (`omw_GetWorldPosFromUV`), exteriors only (`omw.isInterior`).
   (a) aerial tint: over the far half of the vista (`omw.fogNear`..`omw.fogFar`), desaturate ~30% and mix toward
   `omw.skyColor`; (b) height fog: density `exp(-(z - omw.waterHeight) / H)` along the view ray, H ~600 units, scaled
   by weather (`omw.weatherID`: Foggy 2 and dawn strongest), colour `omw.fogColor`. Sky pixels (depth at far) skipped.
2. `godrays.omwfx` (high): radial blur of the sky mask toward `omw.sunPos` projected to screen, half resolution,
   scaled by `omw.sunVis`; keep the built-in glare (OT3-925); do not set the disable-glare flag.
3. Settings: low `aerial` (tint only, `uHeightFog = 0`); mid `aerial` with height fog; high + `godrays`.
4. Test: s990 OT3-958's views (inland, coast, grazing) Clear at 12 and Foggy, plus hill-sun at hour 8 for god rays;
   s1280 `far-band pumping`: no new findings (use the fog uniforms, not the dynamic view distance).
Cost: (a)(b) ~0.2 ms all tiers; god rays ~0.5-1 ms high. Engine rebake (omwfx) + WG5.

### R4: water depth colour, shore foam, reflections

Topic how-to: `water-reflection-shore.md`. Files: `fsroot/resources/shaders/compatibility/water.frag` (`realWaterDepth`
:164, `verticalWaterDepth`/`shoreOffset` :262-265).

1. Absorption: `refraction.rgb *= exp(-realWaterDepth * k)` with `k` larger for red than blue, mixed toward a deep
   colour; foam: `1 - smoothstep(0, FOAM_DEPTH, verticalWaterDepth)` broken up by the existing normal-map noise.
   Constants first, a `[Water] web shore foam` switch for the A/B (`?foam=0`).
2. Reflections: `[Water] reflection detail` (`?refldetail=`, OT3-957's A/B): high 2 after OT3-1016, mid/low 0. SSR is
   a later omwfx pass (wareya's SSR water, Apache-2.0 per the prior note, through U2's recipe).
3. Test: s990 OT3-957 views (coast, bay, shore) with foam on/off, then `refldetail` 2 on high.
Cost: foam/depth colour ~free all tiers; reflections +1.5-3 ms CPU high. Engine rebake + WG5 (water module).

### R5: normal and gloss maps generated in the browser

Files: `openmw/components/shader/shadervisitor.cpp:397-445` (auto normal map lookup: today it only finds `_nh`/`_n`
files), `:449` (an `GL_RG` normal map already sets `reconstructNormalZ`), `:463` (auto specular), new
`ImageManager::getGeneratedNormalMap` in `components/resource/imagemanager.cpp` (DXT decode by `osg::Image::getColor`,
as its software path at :202-212 does).

1. When no `_n` file exists and `[Shaders] web generated normal maps` > 0: luminance height, Sobel, strength by path
   (`tx_*stone*`, `*rock*`, `*metal*` strong; `tx_c_*` cloth weak; body, head and hair textures `tx_b_*` off), mipmapped,
   stored as BC5 where `EXT_texture_compression_rgtc` exists (1 byte/texel), else RG8 at half resolution. Generated on
   the engine's work queue, cached in memory (a persistent OPFS cache is a second step). Gloss (high): local contrast
   into a generated `_spec` map's alpha.
2. Settings: low 0 (off); mid 1 (normals, half resolution); high 2 (normals full resolution + gloss). `?gennormals=`.
3. Tests: host gtest for the generator (a flat image gives (0.5, 0.5); a ramp gives one constant tilt; sizes and mips)
   in a `wasm-build/*-hosttest` runner like `nif-hosttest`; WG5: normal-mapped object/terrain permutations
   (`normalMap=1`, `reconstructNormalZ=1`) in `permutations.mjs` or from a `?shaderlog=1` capture (`node
   wasm-build/webgpu/permutations.mjs --add-capture <it>`); s990 views street, ground, hill-isles off/on (a look call);
   s742 mid and high: within budget.
Cost: CPU a few ms per texture once (background); GPU memory on top of the resident textured set: BC5 at full
resolution 1 byte/texel (+100% over a DXT5 diffuse, +200% over a DXT1 one), RG8 at half resolution 0.5 byte/texel
(+50% / +100%); ~0.1-0.3 ms fragment cost; download 0. Engine rebake + WG5.

### R6: higher-resolution textures

Blocked on a `docs/LEGAL.md` decision; no code before it.

1. Server route (verified owners only): a tool `server/tools/upscale-textures.mjs` running Real-ESRGAN with its own
   released models (BSD-3-Clause; no CC BY-NC models), output re-encoded to DXT with mips, served as a mod data dir
   through the OT3-278 mod route behind the same ownership gate as `/mwdata` (`server/src/net/mwdata-routes.ts:117`,
   `mayServe`). The peer gets none (it renders nothing).
2. Browser route: ONNX Runtime Web on WebGPU with an SRVGG-class compact model, once per texture, cached; high tier and
   WebGPU-capable browsers only.
3. Settings: low vanilla; mid 2x terrain (LTEX textures) only; high 2x terrain and architecture (`tx_*` used by
   `in_`/`ex_` meshes). Served as separate mod sets per tier.
4. Test: s742 per tier (budget), s850 when it runs (first-use download hitches), s990 views grazing/street (look).
Cost: download +3x per 2x texture on first use; GPU memory up to ~620 MB resident for everything at 2x (high only).
Server tool + mod data, no engine rebake (data), a peer image rebuild only if the route changes.

### R7: skin and hair shading

Files: `openmw/apps/openmw/mwrender/npcanimation.cpp` `insertBoundedPart` (:715; the hair part is `ESM::PRT_Hair`,
:249), `components/shader/shadervisitor.cpp:774-785` (the user-value -> define pattern of `simpleLighting`),
`fsroot/resources/shaders/lib/core/lighting_fragment_impl.glsl` (the diffuse term).

1. Tag the part's node `setUserValue("skinShading", true)` (head and body parts) or `"hairShading"` (hair), then
   `recreateShaders` on it, as `sky.cpp:473-475` does for the rain; the visitor turns them into `@skinShading` /
   `@hairShading` defines.
2. Skin: wrap lighting `(dot(N,L) + w) / (1 + w)`, w ~0.3, the wrapped part tinted warm; hair: a Kajiya-Kay highlight
   along the card's tangent (from UV derivatives), shifted by a per-strand noise.
3. Settings: `[Shaders] web character shading` low 0, mid 1 (skin), high 2 (skin + hair); `?charshade=`.
4. Test: WG5 permutations for both defines; s990 ticket with a face view in daylight (an NPC who stands still near the
   Seyda Neen start; pose from the refs) and at a lamp at night; s989 parity.
Cost: a few ALU on character pixels; more shader programs (compile at first sight). Engine rebake + WG5. AA first.

### R8: sky scattering tint, cloud parallax

Files: `fsroot/resources/shaders/compatibility/sky.frag` (`paintAtmosphere`, `paintClouds`), `apps/openmw/mwrender/
sky.cpp` (`SkyManager::create` :296, cloud meshes :334-347, `setSunDirection` :901).

1. Tint: a `uniform vec3 skySunDir` set in `setSunDirection`; in `paintAtmosphere`/`paintClouds` warm the band within
   ~20 deg of the horizon on the sun's side at dawn/dusk, cool it at night.
2. Parallax (high): a third cloud mesh with the current cloud texture, scale 1.1, scrolled at 0.6x `mCloudSpeed`,
   opacity 0.35, updated with the others in `SkyManager::update` (:548); `[Video] web cloud parallax`.
3. Settings: low off; mid tint; high tint + parallax; `?skytint=`, `?cloudpar=`.
4. Test: s1000 `HARNESS_RENDERER=both` (dawn, noon, night, rain, ash states; every key in the WG5 corpus); s990 hill-sun.
Cost: tint free; parallax +1 draw, ~0.1 ms. Engine rebake + WG5 (sky module).

### R9: grass and groundcover

1. Engine support exists: `[Groundcover] enabled`, `density`, `rendering distance` (`settings-default.cfg:1200`) with
   groundcover plugins listed as `groundcover=` content; shaders `compatibility/groundcover.{vert,frag}` are in the WG5
   coverage. The content comes either from a mod whose licence allows re-hosting, served by the OT3-278 mod route (to
   browsers only: the peer skips it), or from a procedural generator (instances on grass-type LTEX layers, none on
   roads), an L-sized tool.
2. Settings: low `enabled = false`; mid density 0.3, rendering distance 1024 (~15 m); high density 1.0, 2048 (~30 m);
   `?grass=0`.
3. Test: s990 views isles-paddy, isles-trees, hill-isles; s989 frame cost in the Ascadian Isles; s742 mid/high.
Cost: fill-heavy: mid ~0.5-1 ms, high ~1-2 ms GPU; a few MB of instance data; download = the mod's size. No engine
rebake for a served mod (data); WG5 only if new permutations appear.

### Per-tier settings, all items (the target state)

| key (page `?`) | low | mid | high |
|---|---|---|---|
| post chain (`ppchain`) | `aerial,adjustments` + AA | `ssao,aerial,adjustments` + AA | `gtao,aerial,godrays,adjustments` + AA |
| `[Post Processing] web scene format` (`scenefmt`) | rgba8 | rgba16f | rgba16f |
| eye adaptation (in `adjustments`) | off | off | on |
| `[Shadows] web pcf taps` | 1 | 4 | 4 |
| `[Water] web shore foam` (`foam`) / `reflection detail` (`refldetail`) | on / 0 | on / 0 | on / 2 |
| `[Shaders] web generated normal maps` (`gennormals`) | 0 | 1 | 2 |
| `[Shaders] web character shading` (`charshade`) | 0 | 1 | 2 |
| `[Video] web cloud parallax` / sky tint | off / off | off / on | on / on |
| `[Groundcover] enabled` / density / distance (`grass`) | off | 0.3 / 1024 | 1.0 / 2048 |
| higher-resolution textures | vanilla | 2x terrain | 2x terrain + architecture |

Integrated GPUs stay on the low column whatever their memory (`perf-low-tier-laptops.md`); a key only moves up a tier
after its s989 frame cost and s742 memory are on record for that tier.
