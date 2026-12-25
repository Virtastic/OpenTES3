# 1420. Draws kept from frame to frame could not be turned off for everybody without a new engine

- **Where:** `play/index.html` (`OMW_FX_EFFECTS`, `omwGpuSwitches`), `server/src/config.ts` (`WEBGPU_FX`).
- **Who is affected:** everybody on WebGPU, if a kept draw is ever stale: an object missing, in its old place, or with
  another one's texture. Not seen: findings 1320 to 1322 have not run in the game yet.
- **Severity:** medium (the way out of a fault, not a fault).
- **Ticket:** OT3-2628.

## Fix

`[fx] off = ["wgkeep"]` and a restart of the server: every browser draws everything in full from its next page load, as
`?wgkeep=0` does for one player. An explicit `?wgkeep=1` still wins. The cost is main-thread time, about 5 us for each
object in view (round 10's measurement, `wg_keep.hpp`).

## What can change under a kept draw

No stale case was found in this review. It missed one: it took for granted that every mesh has a draw callback, and with it
a table of kept draws, of its own. Copies share it: [finding 1422](1422-merged-pieces-shared-one-table-of-kept-draws.md).
"Host" is run with the real scene (`tools/scene-keep`), the picture compared with drawing
everything in full; "read" is by reading only.

| what changes | what the kept draw does | how known |
|---|---|---|
| a texture or mesh freed, or another one at its address | refused for what it names | host (1321) |
| a texture resized or rewritten; a render target dropped or resized | refused | host |
| a value (sun, fog, a light list) | kept, with the value written anew | host for the value; read for a new light list (found again by name) |
| the uniform ring grows | kept in that frame, refused in the next (its bind groups went) | host |
| the vertex and index buffers grow | kept: the buffer is looked up at each draw | host |
| a second target of another format | refused | host |
| one body drawn for its depth, then its colour (ghosts) | one record for each state | host; that the engine gives each its own is read (`keepSlot`) |
| a pipeline that is ready late | nothing is kept until it has drawn with it | host |
| more bind groups than the cache holds | all refused | host |
| a cell let go | what a record names is held; records unused for 120 frames go | read |
| canvas resized | the post targets go with every bind group | read |
| local map, inventory figure, race preview | a record for each camera; the projection's direction is compared | read |
| animation blending, relief, SMAA, lamp shadows off | moved vertices or another texture refuse; SMAA is a full-screen pass, never kept; the lamps' switch is a value | read |
| a lost graphics card | the page loads again, nothing survives | read |

What it rests on without a check: OSG's counts of changes (`dirty()`), and that a state object changed in place is one of
the kinds `attributeContent` reads. The other kinds the engine sets (polygon mode, line width, stencil, mask of the second
target) are not read by the WebGPU path at all.

## Proof

`fx-killlist.test.ts` failed first. The page and the server also named `ghosts` in another order, which had that test red;
they agree again. `scenekeep.test.ts` has a second story of 32 frames for the table above, and a check that every counter
in `wgpu_scene.cpp` that can make a record stale says what moved. With one of those notes taken out the story ends with "a
released bind group is bound". No browser and no real card.

Page and server only; no engine rebake.
