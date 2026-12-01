# Terrain: one draw per texture layer, and stretched textures on slopes

Area: terrain (meshes/textures/performance). Tickets: OT3-923 (terrain layer tiling, shipped),
OT3-955 (composite maps, decided), OT3-811. Priority: **P1** (measure the terrain's share of draws;
then single-pass splatting), **P2** (triplanar on steep slopes, a look call).

## Current state

- **Multi-pass layers.** `Terrain::createPasses` (`openmw/components/terrain/material.cpp:221-280`)
  makes one `StateSet` per texture layer of a chunk (`diffuseMap` on unit 0, that layer's blendmap on
  unit 1), and the chunk geometry is drawn once per pass, blended over the previous one
  (`chunkmanager.cpp:208-245`, `setPasses`). Every pass runs the full terrain fragment shader
  (`files/shaders/compatibility/terrain.frag`): per-pixel lighting over up to 32 point lights, the
  shadow lookup, fog. Beyond one cell the chunk switches to a single composite-map pass (512 texels
  per cell; OT3-955).
- **How many layers the retail land has** (counted 2026-12-01 from the LAND `VTEX` records of the
  three masters, read-only; the engine also pulls in neighbours' layers at chunk borders, so the real
  counts are a little higher):

  | chunk | n | mean layers (= draws) | p50 | p95 | max |
  |---|---|---|---|---|---|
  | whole cell | 1415 | 5.6 | 6 | 11 | 15 |
  | half cell | 5660 | 3.7 | 4 | 7 | 13 |
  | quarter cell | 22640 | 2.4 | 2 | 4 | 8 |

  So each near terrain chunk costs ~2.4-3.7 draws and shades its pixels that many times, lighting and
  shadows included, before any object is drawn.
- **Planar UVs.** Terrain UVs are the vanilla planar XY projection (`terrain.vert` `uv =
  gl_MultiTexCoord0.xy`, tiled by `osg_TextureMatrix0` since OT3-923), so steep slopes stretch the
  texture along the fall line. Visible in
  `~/opentes3-work/logs/wg-b7c67860-evidence/webgpu-shadows/webgl2-hill-slope.png` (the hill at
  -1,-8): the near slope reads as streaked, smeared rock. Vanilla does the same; with per-pixel
  lighting and a 16384 vista it is more noticeable on the big hills (West Gash, Red Mountain).

## Improvement 1 (P1): single-pass splatting

Draw each chunk once: put the chunk's layer textures in a `sampler2DArray` (WebGL2 core). The
retail land textures stack cleanly: of the 134 `LTEX` records in the three masters, 132 point at a
256x256 DXT1 DDS and 2 at a file in no BSA (counted 2026-12-01), so one global array of all of them
(~5.8 MB with mips) serves every chunk; pack up to 4 blend weights per `RGBA8` blendmap
texture (2 textures for 8 layers covers the quarter-cell max and p95 of half cells), and blend in the
shader before lighting. Lighting, shadows and fog run once per pixel instead of 2.4-5.6 times.

- Draws: the near terrain's draws drop by the mean layer count (2.4-3.7x fewer for those chunks).
- GPU: fragment cost of the near land drops by roughly the same factor minus the extra texture
  fetches (up to 8 diffuse + 2 blend fetches in one pass instead of 1+1 per pass).
- Chunks with more layers than the array path takes (whole-cell chunks up to 15) fall back to the
  multi-pass path, or the global array is used with an index per layer.
- Upstream OpenMW keeps the multi-pass design; this would be a web-side change in `material.cpp`,
  `chunkmanager.cpp` and the terrain shaders. WebGPU: texture arrays are core; the WG5 bake and the
  bridge's texture binding need the array type.

**Cost:** 1.5-3 weeks (array building at load with the DXT blocks as stored, the packed blendmaps, the
shader permutation, composite maps unchanged, s989/s990/s1280 on both renderers). Frame time: CPU and
GPU both down on the near land; measure the terrain's share of draws first (the draw counter in
`perf-cpu-draw-calls.md` with a `?dt=0`/terrain-off A/B, or by counting terrain passes in the cull).
Memory: a texture array of the 132 land textures (~5.8 MB DXT1 with mips) instead of the same
textures bound singly. **Risk:** browser: medium (a new terrain path; black-land style
regressions are caught by s989's `blackLand`). Multiplayer: none (render only; the peer has no
renderer). **Needs:** engine rebake, WG5 bake. **Licence:** none.

## Improvement 2 (P2): triplanar on steep slopes

In the same shader (once single-pass), sample the layer textures with a triplanar projection where
the normal is steep (|n.z| < ~0.7) and keep the vanilla planar UVs elsewhere, so flat ground looks
exactly like vanilla and cliffs stop smearing. Cost: 2-3 extra fetches per layer on steep pixels only;
2-4 days once Improvement 1 exists (much more on the multi-pass path, where every pass pays it).
**Risk:** look (the blend seams between projections must be soft; a maintainer call on how far from
vanilla). **Needs:** engine rebake.

## Improvement 3 (P3): detail texture up close

At the player's feet a 256 px terrain texture tiled 16 times per cell (~0.5 texel/cm) magnifies into
blur (the near bank in `webgl2-ground.png` of the same evidence set). A faint, high-frequency,
tiling greyscale detail texture (our own, procedural or CC0) modulated in over the first ~10 m adds
grain without changing colour. Needs a small new asset we author; P3 because it changes the look.
