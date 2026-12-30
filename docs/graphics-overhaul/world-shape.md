# The shape of buildings, rocks and caves near the player (OT3-2609)

2026-12-22, merged after the release of 2026-12-25 (`ot3-jan-shape`). Counted on the host over all
7,250 drawn retail meshes and every placed object of the three masters. **Nothing here has run in the engine**: the
pictures come from a small rasteriser with sun and sky light, no shadows and no generated normal maps.

## In short

- **Buildings gain a lot, for nothing.** Their edges are bevelled already; the normals hide it. Weighing each normal
  by the size of its faces makes walls shade flat and edges catch the light. No triangle is added, none moves. Built:
  `[Models] mesh face normals`, `?meshflat=1`, `[fx] off = ["meshflat"]`. Off by default. Fit for every tier.
- **Rocks and caves gain next to nothing from more triangles**, within the distance the surface may leave its
  collision. Built, rendered, and left out.

## What the files say

- **Hardly an edge of a wall is a knife edge.** Of the length of all inner edges of Hlaalu pieces 32% are convex
  bends of 20 to 60 degrees, the strips along the corners, and 3% are sharper. In the other styles the strips are 10 to 25%,
  the sharp ones 1 to 11%; planks and docks have 22%, Imperial, Nord and common houses 18%.
- **But the normals were averaged over wall and strip alike.** A wall then shades like a cushion: light and dark smear
  across it, wedges of light stand on flat plaster, and the strip looks no different from the wall.
- **Rocks have no hard corners in their shading either** (under 1% of edge length). What shows is the outline, straight
  for about 100 units at a time.
- **Collision is not the drawn mesh in vanilla.** Where a file has a collision mesh of its own (193 of 410 rocks, 391 of
  437 cave pieces), what one stands on lies a median 5.4 units off the drawn rock, 1.7 in caves; 40% of the rock is
  off by more than 8.
- Rocks stand tilted: 22% by more than 5 degrees, 12% by more than 20. Half are scaled by 1.3 or more, up to 2.

## Buildings: how it works

`openmw/components/nif/facenormals.cpp`, in the cleanup pass, on the player's device as a mesh loads:

1. All shapes of the file are welded into one surface, and triangles within 3 degrees become one flat face.
2. Corners that share a normal today go on sharing one: the mean of their faces, weighed by the corner's angle and the
   **square of the face's area**. A strip a tenth of the wall turns the wall's normal by less than half a degree. Faces of like
   size (columns, arches, domes) keep the mean they had.
3. Where two large faces of like size meet at over 65 degrees and share a vertex (floor and wall, the sides of a
   plank), no one normal serves both: the vertex is given twice.
4. Normals that no mean of the faces explains were made by hand and stay. So do things that move, leaf and window
   cards, signs, rocks, plants, and the kinds `mesh round outlines` works on.

Collision reads the same triangles in the same places; only the numbers of some vertices differ.

Area of large flat faces (over 2,000 square units) whose shading normal leans more than 20 degrees off the face, in the
meshes that change, by placed objects:

| | before | after |
|---|---|---|
| Hlaalu | 77% | 9% |
| Velothi | 46% | 11% |
| Vivec | 63% | 17% |
| Imperial, common, Nord | 38% | 9% |
| Dwemer | 56% | 26% |
| Daedric | 72% | 20% |
| strongholds | 60% | 20% |
| docks, bridges | 64% | 31% |
| Mournhold | 40% | 7% |
| Redoran | 28% | 12% |
| Telvanni | 35% | 30% |

Telvanni and Redoran houses are grown, not built: few flat faces, little change, as it should be.

- **Cost:** 2,022 of 2,116 building meshes change; 29,931 vertices more on 2,028,893 (1.5%); no new
  draw by itself (paging weighs vertex counts when it merges, so a border case may tip; not counted). Load: 0.6 ms
  of native CPU for the middle mesh, 2.4 at the 90th percentile, 66 for the worst (the prison ship, 32,000 triangles), on a loaded
  machine. The browser is slower and has not been measured.
- **Closed:** all 2,116 have the same open edges as before, and no corner moved (a second program checks).
- **Where two pieces meet** (411,985 points in all cells): the two shade alike within 3 degrees at 66% of them, 42% before. At
  0.8% the difference grew by more than 15 degrees: Dwemer corridors, the Imperial spiral stairs, strongholds. **Look there first.**
- A recess with a very narrow rim, such as the niches of the Hlaalu tower, loses the false shading that made it look
  deep. What is left is the true shape and the lines painted in the texture.
- **Stairs seen from above** lose the ripple of light and dark that showed the steps (Dwemer ramps most of all): every
  tread now shades as level as it is, and a riser is not in sight. To judge in the engine, with its shadows.
- **Planks of docks and platforms** looked like separate rounded boards; they now lie flat, as they are, and only the texture
  and the gaps part them. The largest change of all by eye, so ask about it by name.

The rebuild needs nothing for this: the normals are in the vertices before any renderer sees them.

## Rocks and caves: tried, and left out

Every long edge got a point in its middle, twice over, moved along the curve of the normals and by a fixed noise, closed
at every seam. Limits, in the file's units (a placed rock is up to twice as large):

- 1.5 where one can stand, 8 on steep sides, for feet and things on ledges;
- never more than 0.5 inwards, so that feet do not float and the old mesh's shadow does not fall on the new surface
  (the shadow bias hides about 1 unit; computed by part shadow).

| mesh | triangles | with a limit of 64 units an edge | with 24 units |
|---|---|---|---|
| terrain_rock_ma_54 | 396 | 1,374 | 9,642 |
| terrain_rock_bc_18 | 174 | 1,570 | 14,348 |
| ex_t_rock_coastal_01 | 228 | 620 | 4,226 |
| in_moldcave2_s_05 | 608 | 1,748 | 13,012 |

In grey clay the finest one looks like rock. With the texture on it is hard to tell from the original, at 20 to 80
times the triangles; at the middle setting one does not see it at all. Rocks and caves are 52,000 of the 283,000 triangles in
the middle 3x3 cells, 268,000 in the worst, so even four times as many is a lot to pay for that. The weighed normals do not help them
either: they bring the flat facets out.

**What would help rocks** is unevenness between the size of a triangle (100 units) and the grain of the texture, in the
**light only**: per pixel, from a fixed noise or the rock's own texture, near the player. It leaves collision and
outline alone and costs no triangle. That is the material's business (`material.md`), not the mesh's. A changed outline needs
a changed collision, on the sim peer too.

The room for finer levels in the shared types (`Part::finer`, version 1) stays useful for round things and gear.

## Next

1. A bake, then `?meshflat=1` against the page: s2009 (`OUTDOOR_LOOKS=meshflat`) and s2005 (look `meshflat`). Unrun.
2. If the maintainer says yes: on for every tier.
3. Crates, tables and shelves have the same cushions. They were left to `mesh round outlines`, which reads the normals.
   Together the two need an order: round first, then weigh.
4. True bevels on the corners that are sharp (planks, some Imperial walls): one strip of about 1 unit, inwards. Worth it only if
   the pictures still show knife edges.
