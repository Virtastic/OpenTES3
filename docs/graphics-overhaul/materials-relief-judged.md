# Generated relief and gloss, judged on the retail textures (2026-12-22)

> **Rebuild (pass 328): easier, step 2.** Parallax (section 4) needs 59 more baked shaders today, and one branch in the one lit shader. Do not add it before.

OT3-2510 (classes), OT3-2511 (generator), OT3-2512 (gloss on high), OT3-2580 (`?relief=old` and the pictures). Looked at with a host tool that runs
the engine's own `normalgen.cpp` and `materials.cpp` over the 4,783 retail textures and draws colour, normal, relit and relief only. **Not seen in the
game yet**: it needs an engine rebake. No shader changed, so there are no new WebGPU keys (nif-scan: the same 24 mesh materials; ground uses the keys of dirt).
The maps have a thread of their own (OT3-2513, January session, not run in a browser yet): a frame pays for the copy of the texture and of the result only.

## 1. What was wrong

| seen | example | now |
|---|---|---|
| 835 textures in the wrong class, a sixth of all placements | grass ground without relief (`tx_grass_01`), netch leather and fur as steel, adobe as rough stone, `tx_wickwheat_*` and skulls with bumps | rules in `materials.yaml`; classes `leather`, `fur`, `fibre` |
| a change of colour stood up as a cliff | the sheet on `tx_fabric_burgundy_bed`: 35 degrees in the test picture | under 2: where the hue changes, the slope is taken back |
| the grain of a face was raised with its joints | `tx_imp_wall_01`, `tx_wall_brick_imp_01`: joint 64, face 8.7 degrees in the test picture | joint 22, face 0.9 |
| light mortar stood out of the wall | `tx_strong_tile00`, `tx_redoran_tile_01`, `tx_telv_roof01` | seven names in `light-joints:`, looked at one by one |
| metal shone more on high than on mid | everything with a grit floor or a painted shine | the gloss map is made from the roughness mid uses |

Relief is still a guess from paint. Painted light that keeps the hue (a drawn shadow under a beam) still reads as depth;
a texture where that shows belongs in class `none`, or its own class with `normal: off`.

## 2. Cost

- Two maps of a 256 x 256 texture on high: 262 KB, was 524 (gloss at half the size), so 96 MB hold about 366 of them, not 183.
- Time a map (on the main thread until OT3-2513; 73 retail textures of 256 x 256, best of 9, processor time, host without vector code): mid 2.8 ms, was 3.3; high 10.8 ms, was 13.7.
  WebAssembly is slower than the host; the ratio is what counts.

- Between visits (OT3-2514, January session, not run in a browser yet): at most 24 MB on mid, 48 on high, in the origin's private file system. Read before the
  engine starts (the start waits 1.5 s at most). A tenth of the storage (128 MB at most) is left alone, and a save that does not fit empties this store
  first and waits 3 s for that at most. Another material table, generator, set of textures or order of texture mods makes the kept maps void. `?keepmaps=0` switches it off.

## 3. Pictures: before and after

`MEASURE_ON=1 OUTDOOR_LOOKS=relief SCENARIOS=s2009` (two clients one after another, about 30 minutes): a Balmora house at 300 units (the biggest change), the same street, a Dwemer
wall at Nchuleft (hardly changes: a control), Telvanni stones at arm's length (the likeliest to be too strong), the wall of Buckmoth fort. By hand: `?relief=old`,
and go away and come back once, because a wall takes its generated map when it loads the second time. `tx_dwe_brick00` is not placed in Vvardenfell, only in Tribunal's halls.

## 4. Proposal: deeper relief (parallax) on flat, blocky walls and floors, high only

Not coded. The shader has it already (`lib/material/parallax.glsl`, `@parallax`: one height sample shifts the texture by up to 0.02 of its
width, 5 texels of 256), used today only for `_nh` files, which retail does not have.

- **Where:** block and brick walls and floors whose joints are dark and whose meshes are flat: `tx_imp_wall_01..03`, `tx_imp_floor_01/02`,
  `tx_ex_stronghold_wall*`, `tx_strong_tile00/01`, `tx_stone_hlaalu_floor`, `tx_mh_floor_01`, `tx_wall_brick_imp_01`: about 12,000 placements. Not caves and
  rocks (curved, the edges slide), not trims (the shift reaches the next strip of the picture).
- **Memory:** the height needs the map's fourth channel: 175 KB more a texture, about 3 MB for these.
- **Frame:** one more texture read a pixel on those walls. Not measured.
- **WebGPU keys:** a parallax twin for each key with a generated normal map. The corpus has 59 of those for objects (29 with gloss) before the
  global switches are expanded, so at most 59 more; fewer if held to opaque walls.
- **Edges:** the shift is not cut at a wall's end, so a corner shows up to 5 units of slide on a 256-unit wall. Fading it out with distance and at grazing
  angles hides most of it and needs a shader change.
- **Recommendation:** after Christmas, and only if the pictures of the new relief still look flat. The joints are 2 to 4 texels
  wide, and a 5-texel shift of a joint that narrow is mostly seen as swimming.
