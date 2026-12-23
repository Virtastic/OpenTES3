# Grass made on the graphics card (part "plants" of the WebGPU rebuild)

> **Copied from the branch `ot3-fan-b7-grass` (`7212697b6`) by pass 347, so that the top 10 can be read in one place. A design, nothing built.** Files and switches named below exist only on that branch, unless they are in this one as well. If the branch is merged, its version of this note wins.

OT3-2585, 2026-12-22. **A design. Nothing of it is built and nothing has run in the engine.** It belongs to step 3 of
[`../webgpu-engine/PLAN.md`](../webgpu-engine/PLAN.md); until then `?grass=1` stays what it is, off by default.
Limits: plants from the player's own Morrowind files or plain blades from our code, no new textures, no effect on play.

## What today's grass gets wrong

| fault | how we know | what the new design does |
|---|---|---|
| plates across the sky, no grass (OT3-2494) | finding 1351: the baked shader's fade start differs from the engine's in the fourth decimal (5529.600000 against 5529.599609), so the page falls back to WebGL2, where the per-clump step landed on another mesh. Fixed in `e0b806e73` (`ot3-fan-b5-wgparity`; its host tests pass), needs an engine rebake, not yet seen in the game | no per-clump attributes on the old path, no number baked into a shader |
| grass stands beside its ground, up to 128 units onto a road | **measured:** the engine's own `sampleBlendmaps` and texture matrix, compiled on the host and asked at 92,480 points. The texel under a point is `floor(x - 0.25), floor(y + 0.25)` in all of them; `place()` uses `floor(x), floor(y)`, right in 56.6% | the plant map uses the drawn place |
| half of every clump is in the earth | read from the meshes: `flora_grass_02` to `04` reach from -24..-29 to +24..+29, and the origin goes on the ground | the foot goes on the ground |
| grass through houses, bare circles round small things | read: 192 units round every object, 512 round a door, whatever its size | the real outline of what stands there |
| whole towns bare, with a straight edge at the cell border | read: a named cell gets none. **Measured:** 61 named cells have grass ground, Pelagiad 80% and 62% | towns are treated like all other ground |
| a ring where it all ends | read: every clump fades between 5,530 and 6,144 units | each clump has its own distance and sinks into the ground |

## How it works

**1. A plant map per cell, on the CPU, once.** 129 x 129 points, one every 64 units, the edge shared with
the next cell, RGBA8, 65 KB. Alpha: how thick and which
kind of plant, 0 for none. Colour: the ground's own colour there (vertex colour times the mean colour of the texture).
Zero on every texture that is not on the grass list, wherever a road has any share, on slopes over 0.75, below 8 units above the
sea, and where a triangle of a placed object comes between 8 units under and 96 units over the ground. The outline reads
the game's files, not the state of a quest, so every player has the same map.

*Which texture lies where* comes from the terrain part, `weights()` in `wasm-build/webgpu/gen/terrain/ground_borders.hpp` (on
`ot3-fan-b7-groundblend`, `938a90491`; `Edges::Wander` is borders on, `Edges::Squares` off): the share of each texture at every one of these points. With its new
borders a road's edge wanders by up to 175 units from the squares of the land record. The borders are a switch, and the
clumps must be the same for a player who has them and one who has not. So a point takes the smaller grass share and the
larger road share of the two ways to draw the ground: never on a road in either, at the price of a slightly wider bare rim.

**2. Clumps, on the GPU, every frame, kept nowhere.** The CPU hands over the list of 512-unit tiles near the eye that have any
grass. A compute step puts one candidate in each square of a grid that is fixed to the world. A whole-number hash of the
square gives its place, turn, size and its own farthest distance, so all players see the same clump. It reads the plant
map and the ground's height, drops what is out of view, and writes 16 bytes a clump: x and y (16 bits each), z,
turn + size + ground normal + sinking, colour.

**3. One indirect draw per kind of plant for the whole view,** three or four in all, not one per cell. The list is bound as an
instance-step vertex buffer, so compatibility mode needs no storage buffer in the vertex stage.

**Look.** `flora_grass_02` to `04` at about half size: 25 to 30 units high, a person is about 128. Lit with the ground's normal
and tinted by its colour, darker at the foot. Bent by the same `omwWindSway` as the trees, more at the tip. Around loose
items near the player (32 circles at most) the grass sinks away, and the player's own feet press it down.

**Depth.** Alpha test, no blending; drawn after solid things and ground, before water and everything transparent. It takes
shadows and casts none. The culling's depth picture is made without it.

## Cost (computed, not measured)

A 90 degree view. Kept clumps get rarer evenly down to none at the reach. The shares are what the retail land has: 0.44 is the 95th percentile
of grass ground in 3 x 3 cells, 0.67 the most anywhere. 45 triangles is about the mean of the three meshes (60, 40, 30).

| tier | reach | grid | asked per frame (0.67) | drawn (0.44 / 0.67) | triangles (0.44 / 0.67) | list |
|---|---|---|---|---|---|---|
| low | none | | 0 | 0 | 0 | 0 |
| mid | 3,072 | 64 | 4,845 | 258 / 393 | 12,000 / 18,000 | 64 KB (4,096 clumps) |
| high | 4,096 | 48 | 15,334 | 834 / 1,270 | 38,000 / 57,000 | 128 KB (8,192) |
| step 5, thick | 5,120 | 40 | 34,484 | 1,867 / 2,844 | 84,000 / 128,000 | 256 KB (16,384) |

Plant maps: 25 cells, 1.6 MB. Extra CPU work at the start: one outline per cell with grass ground (388 of 1,376), not measured.
**There is no measured cost of today's grass on WebGPU to compare with:** before `e0b806e73` grass there ran on WebGL2. That
comparison stays open until a build with the fix is measured. Unknown until a card has run it: the time of the compute step, and what the alpha test costs on an integrated GPU.

## What it needs from the other parts

| part | need |
|---|---|
| terrain | agreed by message on 2026-12-22, a design: heights as an r32float array, 65 x 65 a cell, read in compute; the new ground is drawn at every vertex within 8,192 units, which is past the longest reach here. Diagonal of square (i, j): (i+1, j) to (i, j+1) where i + j is odd, else (i, j) to (i+1, j+1) (both of us read it in `terrain/buffercache.cpp`). The mean colour of each ground texture, and the shares above |
| world | a call at cell load and unload with the placed objects of the cell and its neighbours and their triangles, on the loading thread; the places of loose items near the player |
| cull | a slot for one compute step before the scene, the view's planes; the depth picture if it is there (optional) |
| material | a lit variant: alpha test, both sides, normal given per clump |
| lead | in the frame's data: time, wind speed, the eye's cell as whole numbers plus the rest, the player's feet |

At most 4 storage buffers in the compute stage, `firstInstance` always 0, no optional feature.

## Tests before it goes near a card

The plant map as plain C++ on the host: never on a road, a floor or stairs, against the retail files (skipped without
them) and in small made-up cells; the drawn texel, by the engine's own `sampleBlendmaps`. The compute step's hash and rules
once in C++ and once in WGSL with the same table of expected clumps. Then one picture pair in the Grazelands, Pelagiad and
on a road in the Ascadian Isles, and frame times on the integrated GPU.
