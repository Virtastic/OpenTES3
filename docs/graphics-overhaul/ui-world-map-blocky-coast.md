# The world map: nearest-vertex blocks and a hard coastline (OT3-1065, pass 51)

## What we have now

- `openmw/apps/openmw/mwrender/globalmap.cpp:132-218` `CreateMapWorkItem` builds the world map once from each cell's
  9x9 `WNAM` heights. For each texel it takes the nearest vertex (`vertexX = (cellX * 9) / mCellSize`, line 164),
  with `global map cell size = 18` (`settings-default.cfg:170`): every vertex covers a 2x2 block, so the land
  colours form a visible grid of flat squares.
- Alpha is a hard threshold (`lutIndex < 128 ? 0 : 1`, line 182): the coastline is a staircase of 2-texel steps,
  and the base, alpha and overlay textures are LINEAR with no mipmaps (lines 192-216), so zoomed out the coast and
  the explored-area overlay shimmer when the map is panned.
- On a DPR-2 screen the map is magnified by the GUI scale, so the blocks are 4+ device pixels.

## The improvement

- **WM1 (P3): bilinear WNAM.** Sample the four surrounding vertices (taking the edge row from the neighbour cell, so
  cell borders do not seam) and interpolate before the colour LUT lookup; interpolate the alpha the same way and
  map it through a 1-2 texel smoothstep around 128 instead of the hard threshold. Same textures, same size, same
  palette: the vanilla look without the grid and with a clean coast.
- **WM2 (P3): mipmaps** on the base and alpha textures (generated once on the CPU; they never change). The overlay is
  rewritten per explored cell, so keep it as is or regenerate its mips lazily on window open.
- **WM3 (P3, optional):** offer `global map cell size = 36` on high tier (4x the texels, about 20 MB more for
  Vvardenfell's extent) once WM1 lands, since bilinear data then has detail to show.

## Cost

CPU at map creation only (a worker item, already off the main thread): bilinear sampling is a few ms more over the
whole map. GPU and per-frame: none. Memory: +33% for mips. Effort: half an agent-day plus a screenshot.

## Risk

Low. The fog-of-war overlay must align with the smoothed alpha (the same texel grid, so it does). Saved maps from
older versions use the overlay only, not the base, so no migration. No multiplayer effect.

## Rebake, assets, licence

Engine rebake (C++). No assets, no licence concern.

## Priority

P3: a look polish on a screen players use often, cheap and risk-free; behind the in-world items.
