# Snow and ice (Solstheim): snow burns to flat white in clear weather, no sparkle, ice lit like rock

Area: realism track (materials, tone curve), new subject. Priority: **P2** (SN1 as a test case of OT3-1110, SN2),
**P3** (SN3, SN4). Researched 2026-12-01 (eleventh standing agent, pass 14) from the three ESMs (Bloodmoon's 123
`LAND` records and their `VTEX` texture use, the Solstheim `REGN` weather chances, `STAT` placements) and the 32
`tx_bm_snow*` / `tx_bm_ice*` textures (decoded, one mip down). No harness frame of Solstheim exists. Related: OT3-1110
(HDR and the tone curve), `fog-exterior-aerial-weather.md` E2 and E4, `materials-pbr-lite.md` and
`materials-glass-metal-classes.md` (the class table and G1's hemisphere reflection),
`foliage-backlit-leaves-canopy-normals.md` (the snowy pines), `water-absorption-caustics-regions.md` (cold seas).

## What the data says

- **Snow is 41% of Solstheim's land.** Over the 123 Bloodmoon land cells (x -28..-17, y 15..27), snow and ice
  textures cover 40.7% of the texture tiles: `tx_bm_snow_03` 7.7%, `tx_bm_ice_05` and `_06` 3.9% each,
  `tx_bm_grass_snow_02a` 4.6%, `tx_bm_snow_02` 3.0%, `tx_bm_rock_snow_03` 2.7%, `tx_bm_snow_ice_01` 2.5%,
  `tx_bm_snow_01` 2.3% (18.6% is the default texture under the sea). Placed on top: 2,790 ice statics
  (`terrain_bm_icelayer_01` 948, the sea-ice sheets; `terrain_bm_icechunk_01..08` about 1,100; icebergs) and 1,783
  snow-laden pines (`flora_tree_bm_snow_*`).
- **The weathers:** Felsaad Coast Clear 30, Cloudy 10, Foggy 15, Overcast 15, Snow 20, Blizzard 10; Moesring Mountains
  Blizzard 40, Snow 20, Overcast 20; Isinfier Plains Snow 30, Overcast 30, Blizzard 20; Hirstaang Forest and Brodir
  Grove no snowfall (Clear 20, Cloudy 25-40). Snow and Blizzard have a grey sun (`163, 169, 183`) and ambient
  (`93, 96, 105`); Clear keeps the mainland's sun (`255, 252, 238`) and ambient (`137, 140, 160`).
- **Snow clips in clear weather.** The snow textures are bright and almost colourless (median luma 0.72-0.89,
  saturation 0.01-0.04). Lighting multiplies the texture in display space and the 8-bit target clips at 1: on flat
  ground at noon in Clear the factor is about 1.42 (0.55 ambient + 0.87 sun), so **88-100% of the texels of
  `tx_bm_snow_01..04` and 63-64% of `_05` and `snow_ice_01` come out pure white**, and so do 97% of the iceberg's;
  the drifts, wind ripples and footprint-like marks the artists painted vanish. Under Snow weather (factor 0.95)
  nothing clips. A slope facing the sun clips more (1.55).
- **Snow has no sparkle and ice no gloss.** Retail specular is 0 (`materials-glass-metal-classes.md`), so sunlit snow
  never glints and the ice sheets and chunks shade like matte rock: `tx_bm_ice_*` median luma 0.44-0.67, slightly
  blue (saturation 0.10-0.19), no painted highlight. Shaded snow already reads blue-grey (Clear's ambient is blue:
  `137, 140, 160` times the snow gives about `104, 106, 122`), which is right and should stay.
- **Blizzard** is a fog of depth 2.8-3.0 (the thickest of all weathers) with 750 flakes in an 800-unit cylinder; its
  visibility is `fog-exterior-aerial-weather.md` E2's subject (thick weathers shaped from the eye) and is not
  repeated here.

## Proposal

- **SN1, keep the snow's texture in the sun.** This is OT3-1110's shoulder: with an `RGBA16F` scene and E4's curve
  (PBR Neutral without its toe, compression from 0.76 linear), snow at 1.1-1.3 keeps its texel contrast, compressed,
  instead of none. Make a Solstheim Clear noon pose a required pass of OT3-1110. Until it ships, the snow class can
  take a soft shoulder on its own pixels (above 0.85: `c = 0.85 + 0.15 * (1 - exp(-(c - 0.85) / 0.15))`, per channel,
  which maps 1.0 to 0.945, 1.13 to 0.977 and 1.3 to 0.99, about 12 levels for what is one level today, and leaves
  everything under 0.85 alone); not on any other class.
- **SN2, snow sparkle.** On the snow class, a world-space glitter: a hash of the texel's world position at about 4
  units, a 1-in-300 cell lights up when the reflected sun vector is within about 2 degrees of the eye
  (`step(0.9997, h) * pow(max(dot(R, V), 0), 400)`), scaled by the sun's visibility (shadow) and faded out beyond 1,500
  units and in Snow/Blizzard (sun under 0.7). The glints move as the player walks, the way real snow glitters.
- **SN3, ice as a material.** Class `ice` (`tx_bm_ice_*`, `tx_bm_icelayer_01`, `tx_bm_iceberg`, `tx_bm_snow_ice_01`):
  f0 0.02, roughness 0.15 (sheets) to 0.35 (chunks), G1's hemisphere reflection so the sheets catch the sky, and a
  thin-edge blue tint (`mix(albedo, albedo * vec3(0.85, 0.95, 1.1), fresnel)`). Matte snow class: f0 0.02,
  roughness 0.8.
- **SN4, snow on the pines** comes with the foliage note (the four `tx_bm_snow_pine_*a` textures are in its V1/V3
  list); nothing extra.

## How-to

Files: `files/data/materials/materials.yaml` (classes `snow`: `tx_bm_snow_0*`, `tx_bm_snow_03a`, `tx_bm_snow_ice_01`,
`tx_bm_grass_snow_02a`, `tx_bm_rock_snow_01`, `_02`, `_03`, `tx_bm_snow_rock_01`; `ice` as above), the terrain shader
`files/shaders/compatibility/terrain.frag` (the land layers carry most of the snow: the class must be chosen per
layer, so a per-layer flag uniform beside the layer's texture) and `objects.frag` (statics), their
`fsroot/resources/shaders/` mirrors and the WGSL pair (`wasm-build/webgpu/permutations.mjs`), `play/index.html`
(`?snow=0`), `wasm-build/drawup.mjs` (a pose).

1. **Classes:** add `snow` and `ice` to the class table; the terrain material builder sets a per-layer `layerClass`
   (0 none, 1 snow, 2 ice) from the layer's texture name.
2. **SN1 (interim):** in both fragment shaders, after lighting and before fog, under `#if @webSnow`, apply the soft
   shoulder to snow-class pixels only. Drop it when OT3-1110 lands (its curve does the job for everything).
3. **SN2:** in the same block, the glitter term above, added to the lit colour; `hash` = the usual
   `fract(sin(dot(floor(worldPos.xy / 4.0), vec2(12.9898, 78.233))) * 43758.5453)`; world position from
   `osg_ViewMatrixInverse * passViewPos` (already used by the water shader). High and mid only.
4. **SN3:** the class values through `materials-pbr-lite.md`'s lighting path and G1's reflection.
5. **Test:** a `solstheim-coast` pose in `drawup.mjs` (Raven Rock's shore looking over the sea ice; Felsaad Coast
   Region, which forces Clear like the other regions in `REGIONS` once it is added there) at 12:00 and 23:00, and a
   `moesring` pose in Snow. **Pass:** Clear noon, the share of snow pixels at 255 falls from over 80% to under 10%
   (SN1 interim or OT3-1110) with the snow's own texture visible (local standard deviation at least 4 levels); in the
   turn sequence, glints appear and move (SN2: 0.05-0.5% of snow pixels at 255 that change frame to frame); in Snow
   weather nothing changes but the glitter fading out; ice sheets show the sky's colour toward the horizon (SN3).

**Cost per tier:** SN1 interim about 5 ALU (one exp) on snow pixels, every tier; SN2 about 12 ALU on snow pixels, high and mid; SN3
the class path's cost on ice pixels. Solstheim only in practice (the classes exist nowhere else). Download: none.
Licences: none. **Needs:** an engine rebake (shaders on both renderers, the class table); no peer rebuild.
