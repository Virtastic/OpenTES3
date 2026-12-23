# Round things that look like polygons (OT3-1123, OT3-2501)

> **Copied from the branch `ot3-fan-b6-round` (`4d18e5eab`) by pass 347, so that the top 10 can be read in one place. In code there, off, never seen in the game.** Files and switches named below exist only on that branch, unless they are in this one as well. If the branch is merged, its version of this note wins.

Measured 2026-12-22 over all 7,319 retail NIFs and every placed object of the three masters. Everything
below is worked out on the player's device from their own meshes as they load; nothing is hosted.

## What is wrong, in numbers

- **Not the shading.** Of the edges bent 15 to 61 degrees that a new player meets in the first hours,
  about 2.8 million are shaded smoothly and 18 thousand are split (0.7%). Retail normals are fine.
- **The outline.** A barrel, a pot or a cup has 6 to 12 sides, and its silhouette shows them.

## Smooth normals: `[Models] mesh smooth normals`, `?meshsmooth=1` (OT3-1123), off

`components/nif/smoothnormals.cpp`, in the cleanup pass. An edge is smoothed only where a round profile
goes on (8 to 50 degrees between sides of like width, with another such edge beyond), so boxes, chamfers,
six-sided posts, rocks, Dwemer and Daedric shapes stay hard; never across a UV seam.

- Free: no vertex, no triangle, no draw, no memory. Every tier.
- And **hardly visible**: 526 files, 339 of them placed, 8,217 of 341,951 placed objects (837 of 30,357 in
  the first hours). The cloth bolts and the beams of common rooms are the best of it.
- Its hard edges can still be seen where the two sides have different texture coordinates. Smoothing
  across UV seams would reach about 2,000 more edges in the first hours: not worth the risk.

## Rounder outlines: `[Models] mesh round outlines`, `?meshround=1` (OT3-2501), off, meant for high

`components/nif/roundshape.cpp` gives each edge that runs along a round profile a point in its middle, on
the curve the authored normals describe (PN triangles), so eight sides become sixteen. It is decided once
per edge of the welded surface of the whole file, so creases, UV seams and material borders stay closed:
checked on all 7,250 drawn meshes by a second program, open edges before = open edges after in every one.
Open ends never move. A side that would come out through a label or band on it stays flat.

- **Kinds** (`mayRound`): things picked up, furniture, containers, lamps, plants, static armour, and of the
  buildings only single pieces (columns, posts, rails). 1,180 meshes change.
- **Collision** reads the file, which is not changed. What is drawn beyond the cells around the player, and
  groundcover, keep the file's triangles (`SceneManager::getDistantTemplate`).
- **Draws** are the same: paging decides what to merge by the file's own vertex count.

| place | triangles of placed objects | added |
|---|---|---|
| Seyda Neen, 3x3 cells | 358,078 | +75,262 (21%) |
| Balmora, 3x3 cells | 294,081 | +42,122 (14%) |
| the worst 3x3 cells (4,-7) | 382,702 | +100,332 (26%) |
| Arrille's Tradehouse | 34,668 | +11,300 (33%) |
| the worst interior (a clutter warehouse) | 189,135 | +95,404 (50%) |

Memory: about 60,000 more vertices at the worst, some 4 MB on the card and as much beside it (an estimate
from 64 bytes a vertex). Load: 0.4 ms of native CPU a mesh, 0.5 s for all 1,180 together; the browser is
slower and has not been measured. Frame time has not been measured either: s2009 and s2005 read it.
The added triangles count once for each pass that draws them (the picture, the shadow map, the water's
refraction). A mesh that stands both near and far is kept twice, plain and rounded.

| mesh | triangles before | after |
|---|---|---|
| contain_barrel_01 | 336 | 960 |
| contain_urn_01 | 242 | 640 |
| misc_de_goblet_01 | 172 | 378 |
| misc_com_bottle_01 | 216 | 332 |
| misc_com_bucket_01 | 262 | 398 |
| furn_de_stool_02 | 192 | 334 |
| a_iron_helm_01 | 288 | 450 |
| in_velothismall_column_01 | 216 | 322 |
| flora_tree_ai_06 | 596 | 846 |
| flora_bc_mushroom_08 | 150 | 378 |

## Left out, and why

- **Heads, hands, bodies.** At the same limit they gain 3 to 8% triangles and look the same; at a limit four
  times finer, +56% on heads for a change one has to look for, on meshes the CPU morphs and skins each
  frame. Not worth it.
- **Halls, arches, domes, doors.** Their arches end at the arch of the next file; one side moved alone
  opens a gap. It would need pairs of files that agree.
- **Rocks and ground.** The player stands on them and collision keeps the old shape: feet would sink in.
- **Hard on purpose:** Dwemer, Daedric, ice, crystal, glass and ebony armour.

## Pictures

s2009 (`OUTDOOR_LOOKS=meshround`): a market stall, a yam field, a paddy, a tree. s2005 (look `meshround`):
Arrille's Tradehouse. s1350 has `?meshsmooth=1` against the default page. None
has run: they need a bake.
