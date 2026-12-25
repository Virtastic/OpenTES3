# 1422. A piece of a town could be drawn with another piece's shape, and hundreds were never kept

- **Where:** `wasm-build/webgpu/osg/osg_wgpu_bridge.cpp` (`RecorderCallback`), `wg_keep.hpp`.
- **Who is affected:** everybody on WebGPU outdoors with object paging, since draws are kept from frame to frame.
  WebGL2 never.
- **Severity:** medium. The cost is there in every frame; the wrong picture was never seen in the game.
- **Ticket:** OT3-2645, found by the graphics notes (OT3-1065, pass 331) by reading. It is the likely answer to OT3-2635.

## What the player gets

1. **Slower frames.** At Hla Oad on high about 340 of 1,584 draws were done in full in every frame of a still view
   (counted, build `e737b718`); about 1.5 ms (computed). That these are the merged pieces is a conclusion.
2. **A wrong shape, possible.** One merged piece (some houses' walls, a run of fence) is drawn in place of another and that
   one is missing. It starts when the first piece of a family leaves the view just after the next was recorded again, and
   lasts as long as the view stays the same, not for one frame.

## Cause

At its first cull the bridge gives a mesh a draw callback that holds its kept draws and the stamp of its geometry for this
pass. `osg::Drawable`'s copy constructor copies the pointer to that callback (Drawable.cpp:252; it does not ask the
`CopyOp`, so paging's "no callbacks" does not reach it). Object paging merges copies of meshes. If the mesh had been drawn
before, all pieces made from it shared one table and one stamp:

- the stamp of the pass is the first piece's, so every other piece was refused as "geometry changed", in every frame;
- the slots go by order. The first piece gone, the stamp is the second's; it takes the first's slot and is refused, and the
  third takes the second's slot, whose record fits that stamp: the third is drawn as the second.

## Fix

The callback knows the drawable it was made for. At every cull a mesh whose callback is not its own gets one
(`ownCallback`), with the engine's callback under it carried over. A draw is not kept from a table that is another's.

What was checked by reading:

| question | answer |
|---|---|
| Threads | The page culls and draws on one thread (`SingleThreaded`), and only there is the callback set. Copies are made on the paging threads and only take the pointer (counted, atomic). They copy the originals, which have none or their own, so a callback being copied is never one being replaced. |
| When does a copy get its own? | At its own first cull, before its first draw. |
| The original freed, its address used again | The address is compared and never read through. At most one mesh can sit at it, so the table still has one user; the old records name arrays they hold, so they do not fit the new mesh. |
| Copies of copies | The same rule; one level or five. |
| One mesh in many places, not copied | One callback as before, one slot for each place and camera. |
| Skinned and morphing bodies | The two buffers copy a source that is not drawn itself, except where paging stands it in a chunk; then they get their own now too. |
| Ground | Its own hook (`Terrain::WebGpu::onCull`), the same rule. |
| Inventory figure, race preview, maps | Their cameras cull with the same visitor; slots are by camera. |
| WebGL2 | No callback is made (`Scene::ready()` is false). |
| Memory | The same number of records: one for each piece in view, in its own table now. |

## What else travels with a copy

| what | harm |
|---|---|
| draw callback | this finding |
| the leaf's StateSet, kept in the same callback | also the last culled copy's; copies from paging share the StateSet anyway. Repaired with it |
| bounding box callback, vertex array callback | the pointer too; ours hold no state (water, grass) or are set anew (bodies) |
| cull callbacks | paging hands the original's to the distant copies on purpose; the billboard's holds nothing, an animated texture's one StateSet for each cull visitor, the same for all |
| StateSet's update and event callbacks | the pointer; a shallow copy shares attributes, textures and uniforms too, and who writes to one takes a fresh one first |
| user data | the container is shared in a shallow copy; the shader visitor copies it before writing, paging drops it. The bridge keeps nothing there |
| change counts of arrays, primitives | start at 0 in a copy, a uniform's at 1: safe because the bridge compares the address with the count, and a record holds what it names |
| the bridge's watchers for freed objects | not copied (they belong to the object) |

## Proof

- `scenekeep.test.ts`, third story (`tools/scene-keep`, 20 frames): the real scene, slot table, stamp, check and ownership
  rule; pieces copied from meshes already drawn. Before: frames 6 to 9 showed the wrong shape and 10 of 40 draws were kept.
  After: the picture of drawing everything in full, and all kept from the second frame after each change. It also plays
  meshes leaving and coming back, a piece at a freed mesh's address, and a second camera in the other order.
- The same file holds the bridge to the rule by its source: one place makes the callback, both culls go through it.
- Not run in the game. To see there: in a still view outdoors on high, 20 s after a load, `moved=` on the perf line falls to
  the re-skinned bodies times their cameras.

Engine rebake; no shader change. `[fx] off = ["wgkeep"]` (finding 1420) turns the whole of it off.
