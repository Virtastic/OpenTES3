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
  1. **Upscale on the server and serve to verified owners only**, through the same ownership gate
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
