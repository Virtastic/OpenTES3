# The ground in one pass, and how its textures meet (part "terrain" of the WebGPU rebuild)

> **Copied from the branch `ot3-fan-b7-groundblend` (`131d8d577`) by pass 347, so that the top 10 can be read in one place. A design, with the code for borders and heights.** Files and switches named below exist only on that branch, unless they are in this one as well. If the branch is merged, its version of this note wins.

OT3-2602, 2026-12-22; takes over OT3-1391, 1392 and 1393. **A design, the pure code for borders and heights, and pictures drawn on
the host. Nothing of it has run in the engine or on a graphics card.** It belongs to step 2 of
[`../webgpu-engine/PLAN.md`](../webgpu-engine/PLAN.md) and waits until step 1 has passed its gate. Held, off by default, for after Christmas.
Limits: the original textures as they are; everything is worked out in the shader or on the player's machine.

## What a player gets

| today | then |
|---|---|
| a road runs in steps of 7 m, square by square | it bends; the corners are gone and the edge wanders a little |
| grass and road lie over each other like two slides, 3.6 m wide | whole stones stand in the grass, thinning out |
| the ground from 117 m on is a coarser picture of itself | the same ground, near and far |
| a rock cuts the grass in a hard line | the last units above the ground take its colour (idea, not built) |

**Seen on the host** (`server/tools/ground-view.mjs`, the player's own files, sunlight only, no objects): from above, cell (5, -8), the
steps of the roads are gone. Close up, a paved street and a stony road beside grass: single stones stand in the grass where today
there is a grey-green blur. Two grey rocks that meet (Molag Amur) change little. The pictures stay out of the repo (they are made of retail textures).

## What today's ground costs

A ground pixel is lit once for each texture of its piece of land, because the generated normal maps split it into passes (OT3-1073).
Computed with `server/tools/land-passes.mjs` (branch `ot3-fan-b6-farshape`), a normal map on every ground texture, objects in front ignored:

| place, tier | ground passes in view | times a ground pixel is lit | with four textures a pass | in one pass |
|---|---|---|---|---|
| Seyda Neen, mid / high | 102 / 120 | 3.28 / 3.14 | 1.13 / 1.11 | 1 |
| Balmora, mid / high | 123 / 132 | 3.15 / 3.14 | 1.24 / 1.24 | 1 |
| by Ghostgate, mid / high | 104 / 127 | 3.14 / 3.14 | 1.07 / 1.07 | 1 |
| Ald'ruhn, mid / high | 104 / 132 | 2.70 / 2.49 | 1.14 / 1.10 | 1 |

So **most of the light saved comes from "four textures a pass"**, which agent a0d32de26cced06c9 is writing for today's renderer. What one pass adds is
one draw instead of about 40 to 55, no composite maps, and a blend that always sees every texture.

**What it would take on each renderer:**

- **WebGPU:** 16 textures a stage by default. Four textures with normal maps, two shadow maps and the map of roofs already bind exactly 16, so more than
  four need texture arrays (256 layers allowed, 124 needed). Then six textures bound do for any number of layers.
- **WebGL2:** also at least 16 a stage, 256 layers. Arrays would work, but OSG would have to upload compressed arrays with their small levels, which we have never
  tried. For the last 0.07 to 0.24 of a lighting: not worth it. The fallback keeps four a pass.

## The design

**Data belongs to a cell, not to a chunk.** It arrives at cell load and stays until the cell leaves. When the quadtree splits or merges, only the
list of patches changes. One slot a cell in each array:

| what | form | a cell |
|---|---|---|
| heights | 65 x 65, r32float, read by `textureLoad` in the vertex stage and in compute | 17 KB |
| normals; vertex colours (alpha = how low it lies, for puddles) | 65 x 65, rgba8, two of them | 34 KB |
| shares of the textures | rgba8, 132 x 132 in two layers: 16 tiles of 33 x 33, up to 8 textures a tile | 139 KB |
| which textures a tile has | 16 x 8 numbers, storage buffer | 0.1 KB |

190 KB a cell, 16 MB for 84 cells (computed; 84 is the most finding 661 counted). Today's composite maps, which go: about 17 MB on mid, and
on high +117 MB since OT3-2065 (that commit's own number).

**The textures** are two arrays, 256 x 256 BC1, about 5.4 MB together, because their small levels differ (counted 2026-12-22): of the 124 ground textures the retail land
uses, 93 stop at 8 pixels (6 levels) and cover 94.7% of the squares, 31 have all 9. An array has one number of levels, so one array would either take
small levels from the 31 or make some up for the 93. One bit of the layer number says which array. The records name 11 more textures that no land uses; two of their files do not exist.
The generated relief (RG8 slopes) is one array: 5.4 MB at 128, 22 MB at 256. A mod's texture of another size gets an array of its own or RGBA8, never a silent resize.

**How many textures meet** (all 24,640 quarter cells of the retail land, new borders included, sea floor too): median 2; four or fewer on 87.6%; eight or fewer on
99.98%. The ninth is dropped. A whole cell has up to 16.

**One draw.** A patch is 8 x 8 squares with one index buffer for all. An instance says cell, place, step between vertices and which edges meet a coarser patch; the
vertex shader moves the odd vertices of such an edge onto the coarser line. The rule for the step is `quadtreeworld.cpp`'s, confirmed by its owner, a0d32de26cced06c9:
pieces smaller than a cell use every vertex, 1 cell every second, 2 cells every fourth. **The step per size is a setting, not a constant:** `?farhills=1`
(`9d25e1eb5`, `ot3-fan-b6-farshape`, off by default) makes everything from one cell up one step finer. Neither needs more heights than the land's own 65 x 65.
**Each square is split into triangles exactly as in `buffercache.cpp`** (the diamond pattern, see plants below): feet and collision use the engine's own land shape, and
another split would show as feet that sink or float. A patch starts at an even vertex, so one index buffer has the pattern right everywhere.
Within 8,192 units every vertex is drawn.

**The pixel.** Read the shares; for each texture that lies here (1.32 on average, one alone on 68% of the ground), read colour and slope with
gradients taken once outside the loop; add them up by share; light once with the function the objects use.

### Borders without steps (`gen/terrain/ground_borders.hpp`)
Worked out on the CPU at cell load. A spline over 3 x 3 squares cuts the corners, a slow noise moves the edge by up to 0.34 of a square (175 units, 2.5 m),
and the blur is made narrower. All of it depends on the place in the world only, so tiles of any size agree exactly along their edges. Kept from vanilla: the quarter of a
square by which its textures lie south east of their squares. 0.5 ms a quarter cell and 8 ms a cell on tonight's laptop (load 70 to 90), on the loading thread.
A road one square wide never breaks. Where two of its squares touch only by a corner it stays at half, as today.

`Edges::Squares` gives today's borders in the same form, to the rounding. Low uses it, and the plants ask for both, so that no switch moves the grass.

### The higher texture wins (`gen/terrain/ground_blend.wgsl`, `ground_height.hpp`)
Height is the logarithm of the brightness, as in the generated relief, measured against the texture's own middle and spread (two numbers a
texture, made at load). It uses the colour that is read anyway: no texture, no channel, about ten operations a layer. Even textures (mud, snow) stay flat.
Strength 5: whole stones stand in the grass; at 10 crumbs lie far into it and cracks fill up.

**Near and far.** The small levels of a texture are more even, so far away the blend comes close to the plain shares by itself. Not all the way: at 8 pixels, where most retail
textures stop, the heights still spread 0.07 against 0.25 at full size (measured over the 124, weighted by the land they cover). The share of a texture then differs by at most 5 points
of 100 from what the stones near by add up to (computed). There is no second picture of the ground, so there is no border to see.
Open: from very flat angles the shares themselves may flicker. If a card shows that, each cell gets a small mean colour to fade to.

## Low
Low must look as today and cost no more, on an integrated chip too. It gets `Edges::Squares`, no height, no relief, and light at the vertices as today. The pixel
then reads the shares once (twice on the 12% of tiles with more than four textures) and only the textures that lie there, against two reads for every texture of
the chunk today. Computed, so no more than a promise: **if the bench finds low slower, low keeps today's ground.**

## Where rocks and walls meet the ground (not built)
On today's renderer it is not cheap: it needs the height of the ground in the object shader, where no slot is free on high. In the new one the heights are there. An
outdoor object marked "stands in the ground" reads one height; where it is less than about 12 units above it, it takes the ground's mean colour and normal, more so
where its own texture is dark. Two more textures in the object shader and one mark a group; the place comes from the view position, not from a new varying. After the ground itself stands.

## What other parts give and get
- **world:** the land's arrays of the cell and its eight neighbours (two squares deep) at load, a slot below 128, the unload.
- **cull:** a list of patches with boxes, one indirect draw. Order: solids seen last frame, ground, then the test for hidden things.
- **material, light:** light as a function without reads for the surface: `(world position, view position, normal, ground normal, colour, roughness, wetness)`.
- **plants:** heights in compute, the diagonal of each square ((i + j) odd: from (i+1, j) to (i, j+1)), mean colours, the shares.

## A small safe gain for today's renderer (not built, a question of taste)
The new borders are pictures made on the CPU, and today's ground reads just such pictures. They could go into `Storage::getBlendmaps` with another texture matrix and no shader
change, for WebGL2 and WebGPU, near ground and composite maps alike: about a day, an engine rebake, no frame cost expected. The stones in the grass need the shader.

## Checked, and not
`server/test/groundblend.test.ts` compiles the header and the shader's own text (turned into C++) and checks: shares add up to 255, tiles agree, `Squares` equals
today's pictures, borders stay where vanilla has them, roads stay whole, diagonal borders have no steps, bright stands out. **The host pictures are kinder to the distance than the game:** they make
all 9 levels for every texture. **Not checked:** anything on a
card, any frame time, moving pictures (flicker), the look together with normal maps, objects and grass.

**Order when step 1 has passed:** data and patches with today's look (`Squares`, no height), compared picture by picture; then the switch `?groundblend=1` and
`groundblend` in the server's `[fx]` list, off, for mid and high; then the objects' edge.
