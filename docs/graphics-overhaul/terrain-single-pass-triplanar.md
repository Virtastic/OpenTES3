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

## The terrain's share of draws (estimated 2026-12-01, second agent)

A model of the quadtree's chunk choice, run against the masters' land (read-only Python in the
agent's scratchpad, not in the repo): `DefaultLodCallback` (`components/terrain/quadtreeworld.cpp:79-111`)
with the web's settings (Morrowind `mMinSize` 1/8 cell, `lod factor` 1.0, chunks forced to 1 cell
or less inside the 3x3 active grid, distance = eye to the chunk's box at 200 units of eye height),
`composite map level` 0 (a chunk of 1 cell or more is one composite draw), each sub-cell chunk
drawn once per distinct `VTEX` texture in its blendmap (`getBlendmapSize` = 16 x size + 1 texels,
neighbour cells included), and a 91-degree horizontal frustum averaged over four headings:

| place | near (multi-pass) chunks | their draws | draws / chunk | composite chunks | terrain draws |
|---|---|---|---|---|---|
| Seyda Neen street | 26 | 90 | 3.5 | 4 | ~94 |
| Balmora street | 31 | 120 | 3.9 | 4.5 | ~125 |
| Vivec | 33.5 | 101 | 3.0 | 5 | ~106 |
| Ascadian Isles | 33 | 122 | 3.7 | 4.5 | ~127 |
| Ghostgate | 31 | 106 | 3.4 | 5.5 | ~112 |
| Bitter Coast rock (s992) | 27 | 97 | 3.6 | 5.5 | ~102 |

Near chunks are 1/8 to 1/2 cell (9-15 of the 1/8-cell size around the player); the vista from one
cell out to 16384 units is only 4-6 one-cell composite chunks in the frustum, so the view distance
hardly moves the terrain's count (at 8192 the totals are within 5 of these). Add the shadow pass:
one draw per chunk inside the shadow range (`terraindrawable.cpp:103-105`), about 5-10.

**So terrain is about 100-130 of the 1300-1700 draws a town frame makes: 7-9%.** Single-pass
splatting would save 65-95 draws a frame (5-6% of the CPU's draw work). The bigger gain is on the
GPU: the near land covers 30-60% of an outdoor frame and every one of those pixels is shaded 3-4
times with full lighting, shadows and fog. That makes Improvement 1 a **GPU and iGPU** item, not a
draw-call item; it ranks below the atlas and the actor work (`actors-npc-draws-skinning.md`) for
the CPU-bound frame, and above them for fill-bound laptops (`perf-low-tier-laptops.md`). Confirm
with the WebGL2 draw counter (OT3-1074) and `?dt=0` before starting.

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
