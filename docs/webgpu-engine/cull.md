# Part cull: what is visible, drawn in few calls

Design of 2026-12-22, one page and its sources. **Read** = in a specification or in a browser's source. **Computed** = counted
from the retail files with a plain CPU cull (`wasm-build/webgpu/gen/tools/cullmodel.mjs`, prints counts only). The test page ran on
software adapters first and on 2026-12-23 on one card, an Arc A750, in Chrome and Firefox. **Nothing has run in the engine or on an
integrated chip.**

## Proposal
**The card run of 2026-12-23 (measured, GPU time a frame):** 1764 recorded indirect draws 5.1 ms, whatever share is in view; 249 compacted ones 1.2 ms
with 0.4 of compute in it; 29 compacted 0.4 ms. So compacted draws are where the new path goes (lead). What to build first is in "A compacted draw" below.
Step 1 was planned with recorded draws of today's merged chunks from render bundles, culled on the CPU (PLAN.md). This page proposes the other way:

**(b): one index list per bucket, written by compute, one `drawIndexedIndirect` per bucket.** Vertices come from storage buffers;
no vertex buffers, no multi-draw, no optional feature. Bucket = pipeline x texture array. Reasons, in order of weight:

1. The number of draws no longer follows the scene. Render bundles take N draws off the main thread, but Chrome (Vulkan path) and
   Firefox replay a bundle command by command [1][2], so the browser's GPU process still pays for N, also for instanceCount 0.
2. Safari: an indexed indirect draw whose pipeline has a vertex buffer gets two extra validation draws and a barrier, **each**. With no
   vertex buffer it gets none [3]. This is a cost of every way that keeps today's vertex buffers, recorded draws included.
3. The scene is small: at most 0.35 million triangles in view. Writing 12 bytes for each is 4.2 MB a frame.

| Balmora, high tier (24576 units) | today's frame | (a) one draw per mesh+material | **(b) one per bucket** | (c) merged per cell+material |
|---|---|---|---|---|
| draws recorded, main view | 1477 to 1762 a frame, measured 2026-12-01, with people and ground | 1194 | **29** | 1047 |
| draws recorded, main + 2 shadow + mirror | | 3532 | **about 65** | 2682 |
| triangles drawn, median / max view | | 286k / 353k | **286k / 353k**; with clusters and hidden ones out 78k / 153k | 367k / 482k |
| compute writes per frame, main, max | none | 12 KB | 4.2 MB | none |
| geometry memory | | 5.9 MB | **6.4 MB + index lists 13.3 MB a full view** | 51.5 MB |
| rebuild when one object leaves | chunk | none | **none** | the cell's merge |
| no storage buffer in the vertex stage | | works | falls back to the old path | works |

(a) at 1194: compute can set a count to 0 but cannot remove a recorded draw. Shadow columns: every caster in the 3x3 cells (572
different, 294 cell+material) for each of two maps, an upper bound; (b) needs one draw per map for all solid casters, plus the cut-outs.

**Against today's merged chunks** (the fair comparison for step 1): solid parts after the merge, as `ObjectPaging::createChunk` and the
quadtree make them, for the same 16 views. Recorded = loaded all round the player; in view = the boxes the frustum keeps.

| solid parts, main view | high: recorded | high: in view, median / max | mid: recorded / in view | low: recorded / in view |
|---|---|---|---|---|
| Balmora | 1764 | 431 / 659 | 833 / 255 | 767 / 221 |
| Vivec | 2302 | 605 / 766 | 1047 / 284 | 874 / 207 |
| Seyda Neen | 1825 | 527 / 646 | 1021 / 285 | 861 / 206 |

- Part world counted the chunks with its own tool: 1797, 2266 and 1770 solid parts on high (active and distant). The two agree within 3%.
- On high, merging gives **more** draws than objects kept apart have different meshes (1764 against 1194): many small chunks, many
  materials. It also draws more triangles, 414k against 286k at the median, because a chunk is seen or not seen as a whole; part of
  that is that the chunks keep smaller far objects than the other column.
- About three of four recorded draws have instanceCount 0 in any one view. **Bundles of chunks out of view need not be run at all:** with one bundle
  per chunk and only those in view, the GPU process replays at the median (at most) Balmora 615 (891), Vivec 800 (949), Seyda Neen 671 (908)
  draws on high, 291 to 330 (469) on low. That is about a third of what is recorded; the test page's 1764 replays all of them.
- **What step 1 can claim in the main view is 431 draws at the median on high and 221 on low.** The frame had 1477 to 1762 draws when it
  was measured, on another build and view, with shadow, ground and people in it. That is near the quarter below which PLAN.md changes
  the cut; the bench's count decides, not this quotient.

## A compacted draw: how a vertex finds its group (2026-12-23, on paper; agreed with parts material and thread)
One draw per material holds many groups, so the group's number can no longer come once per instance. Nothing of this is built.

**Choice: a number beside each vertex.** Vertex buffer slot 3 stays a uint32 at location 7 and becomes step mode `vertex`. A group's number is
written beside its vertices when it enters. The low 16 bits are the group's slot, the high 16 are kept for the layer of a texture
array (256 layers by default) and are 0 until then. A group with a slot above 65535 must be refused, never cut off. With layers the shader masks the number. Vertices, layouts, textures and shader text stay as they are; only the step mode in the pipeline key changes (part material read all 42 vertex modules).
- **It fails when two placed groups share a mesh**, because one index value then means two groups. The second and every further one gets its own copy of the
  vertices. These are live objects, and objects a chunk did not merge, which part world makes groups of their own: computed for high,
  about half of 300 to 520 such shapes are repeats: 48,000 vertices to copy in Balmora, 97,000 in Vivec, 107,000 in Seyda Neen, 2 to 5 MB. Live objects (191 round Balmora, counted by part world) come on top; how many share is not counted.
- **Vertices from storage wait** until clusters, a test for hidden parts or objects kept apart are built. They need one fixed layout, so a second copy of all
  vertices (49 MB for merged chunks at 32 bytes; 6 MB when each mesh is kept once), another vertex entry in the generator, and rules for missing inputs.

**Part thread's proposal: yes.** The CPU already knows the parts in view, so it gives every material its count and its place in the list; compute only copies.
- One dispatch, one workgroup per piece of up to 64 triangles. It reads the 16 or 32 bit index, adds the part's base vertex and writes 32 bits.
  No cull pass and no prefix sum. The order is the CPU's, always the same, so equal depths do not flicker. The list can grow before it is written.
- **The draw is then a plain `drawIndexed(count, 1, first, 0)`**, encoded each frame, one per material in view: 103 at the median and 127 at most in Balmora, Vivec 101 / 204,
  Seyda Neen 108 / 176 (computed; 249 was every material loaded). No argument buffer.
- If neither the parts in view nor their places changed, last frame's list still holds and nothing is dispatched.
- A cull by compute (clusters, hidden parts) would bring sums and indirect draws back. That is the step at which storage vertices pay too.

| Balmora, high, computed | number beside each vertex (choice) | vertices from storage |
|---|---|---|
| memory for finding the group | 4 bytes a vertex: 6.2 MB for 1.54M, **per vertex stride in use** (below) | the part's number is in the index; records under 0.2 MB |
| memory for vertices | today's arena, and the copies above | a second copy, 49 MB |
| index list, both | 12 bytes a triangle in view: 5.0 MB at the median, 6.9 MB at most; 17.7 MB if everything loaded were in view | the same |
| upload when a chunk enters | about 12,000 numbers, 48 KB | its vertices again, about 385 KB |
| upload in a frame in which the view changed | 16 bytes a part and 4 a piece: 34 KB, at most 47 (431 / 659 parts, 6721 / 9177 pieces) | the same |
| storage buffers, vertex stage | 1, the group matrices, as now | 3 or 4 |

**The arena decides the 6.2 MB.** A vertex number is offset / stride, and `baseVertex` counts for slot 3 too, so the number buffer runs in step with the arena.
Today's arena mixes strides (12, 36, 44 ...), and two meshes of different stride can have the same vertex number. So there is one number buffer per stride, each as
long as the arena has vertices of that stride's size: 4/36 of the arena's bytes, 4/44 and so on. One arena per stride would make it exactly 4 bytes a vertex. That is the
lead's file and choice. When the arena grows or a geometry moves, its numbers are written again.

**What an integrated chip pays for storage reads in the vertex stage.**
- *Read:* on AMD and Apple chips Mesa compiles vertex attributes into loads inside the vertex shader [7][8], so both ways do much the same work there. Intel has a
  unit of its own for attributes (`VERTEX_ELEMENT_STATE`) [9]; there, storage moves the work into the shader.
- *Measured, Arc A750, 2026-12-23:* our test page's compacted draws do read their vertices from storage. 29 such draws with 285k triangles take 0.20 ms for the
  whole pass, pixels included. So the reads cost less than that on this card.
- *Guess:* an integrated Intel chip has about an eighth of the Arc's arithmetic or less, so up to 1 to 2 ms for the same pass and more on old chips. No integrated chip has run
  the page. The choice above does not depend on it: its only storage read per vertex is the group's matrix, which step 1 reads already.
- *Guess:* the copy moves about 8 MB in a frame in which the view changed (2.5 read, 5 written). That is a few tenths of a ms at the 50 GB/s an integrated chip shares with the CPU.

**Limits of WebGPU it touches** (default / what we need) [10]: `maxVertexBuffers` 8 / 4, as now. `maxStorageBuffersInVertexStage` 8 / 1; 0 in compatibility mode, which stays on the
old path as in step 1. `maxStorageBuffersPerShaderStage` 8 / 5 in the copy. `maxComputeWorkgroupsPerDimension` 65535 / 9177.
`maxStorageBufferBindingSize` 128 MiB: an index arena may grow to 256 MiB, so above 128 it is bound in two halves or the device is asked for more. `maxBufferSize` 256 MiB / 17.7 MB.
Values between the shader stages: no new one. The index arenas and the list need the usage `STORAGE` beside `INDEX`; the copy ends before the render pass begins, so the
two uses never meet in one usage scope.

**Safari:** a pipeline with vertex buffers makes WebKit check the indices of a draw with a pass of its own over them, and each dispatch that may write the list
makes it check again [3]. That is one extra draw and a barrier per material, in frames in which the list was written. Step 1's recorded draws pay two each. Vertices from storage pay none.

**Before anybody builds it: is it the compaction or the indirect draw that helps?** In the card run a draw costs the same GPU time in both ways: 5.06 ms / 1764 = 2.9 us recorded,
0.74 ms / 249 = 3.0 us compacted (with 8000 recorded draws 1.7 us each). All of them were indirect, and each changed its material. Mesa's Intel driver loads the arguments of each indirect draw from memory into registers, one draw after the other [11].
That this is where the time goes is a **guess**. Thread's next run compares the same draws plain and indirect, and times the choice above ("copied 249").
If plain draws are cheap, the smallest thing may win: bundles per chunk with plain draws, culled by whole chunks, no arguments and no compute. In Balmora that is 615 draws (891)
with 470k (687k) triangles instead of 414k (576k).

## The scene, computed
Placed STAT, ACTI, DOOR and CONT without animation; shapes of one state merged inside a mesh as the engine does; far objects from
0.003 x distance. Lamps, items, people and ground are not in it. "Blend" still holds the plants the engine turns into cut-outs.

| | parts (near / all) | different | triangles all / different | materials | texture size+format classes | in view, median / max | not hidden, median / max |
|---|---|---|---|---|---|---|---|
| Balmora | 3333 / 9640 | 1194 | 1.11M / 134k | 249 | 29 | 2346 / 3144 | 623 / 1773 |
| Vivec | 3123 / 11577 | 1126 | 1.15M / 146k | 285 | 30 | 2218 / 3162 | 549 / 1628 |
| Seyda Neen | 3403 / 8922 | 909 | 0.93M / 96k | 232 | 30 | 2332 / 3171 | 520 / 1330 |
| Balmora, Guild of Mages | 671 | 227 | 42k / 15k | 68 | 21 | 136 / 262 | 123 / 194 |

16 views per place, from where NPCs stand, 60 degrees, 3 pixels at 1080p as OSG counts them (below). Half of the different meshes have 64 triangles or fewer.
So a part is not rare: Balmora has 8 per different one. The chunks of today merge them; the new scene should keep them apart.

## How it works
1. **Parts.** One dispatch over all parts: sphere against the view's planes, then the size on screen.
2. **Clusters.** Each different part is cut at load into clusters of at most 64 triangles and 192 vertices (2744 in Balmora, 23031
   placed). Visible parts put their clusters through the same test plus a normal cone.
3. **Order, then expand.** The placed clusters lie sorted by bucket. A prefix sum gives each visible one its place in one index list,
   always in the same order. **Not an atomic counter:** its order changes from frame to frame, and coplanar surfaces, of which
   Morrowind has many, would flicker. The sum at a bucket's borders is its indirect draw. Then one workgroup per visible cluster
   writes `placedCluster << 8 | localVertex`, 3 per triangle.
4. **Draw.** The vertex shader takes cluster and vertex from `vertex_index`, reads the placed cluster, the part's matrix, the vertex.

The list is as long as all loaded parts together, so it **cannot overflow**; nothing is ever dropped. The tests repeat today's main
cull: planes with the far plane, and the 3-pixel test.

**The shadow maps of today need a CPU pass.** They are fitted to the depth range of the boxes in view, so while the old shadow path
lives the CPU tests boxes inside `MWShadowTechnique::cull` in either design. With recorded draws that is the cull itself, about 1800
boxes. With (b) it is extra, up to 9640 (11577 in Vivec) if parts are tested; and only today's chunk boxes give today's range, so
the merged boxes would have to be kept at load for it. Unmeasured.

**Hidden objects, without popping (not in step 1; the ground must be on the new path first, or hills hide nothing).** Last frame's depth alone is wrong as soon as something moves: after a turn of
6 degrees (one frame of a fast turn) 83 parts, at most 188, are visible that were not (Balmora; Vivec at most 286). So two phases:
(1) draw what was visible last frame; (2) build a depth pyramid from **this** frame's depth, test everything else against it, draw
what passes. An opened door, a teleport or a new cell only makes phase 2 larger. Reverse-Z: the pyramid keeps the **minimum** (the
farthest), and a part is hidden when its nearest point, `near / z`, is smaller than that minimum. Odd sizes round up; a sphere that
crosses the near plane is always drawn. The phase costs a second render pass, dear on tile-based chips, so it is a switch per tier.
It saves triangles, not draws (286k to 78k at the median), and triangles are not what is slow today: measure before building.

**Other views, each its own list:** sun shadow, one per map: planes of the map, size in shadow texels, no hidden test, casters behind
the player kept. Mirror: mirrored planes, 20 pixels, as the setting is today. Local and world map: orthographic, only when asked.

## Bytes, buffers, limits
| buffer (all storage) | layout | Balmora |
|---|---|---|
| vertices | 32 bytes: position 3xf32, normal 2xsnorm16, uv 2xf32, colour unorm8x4, 4 spare; those on a cluster's border twice | 5.8 MB |
| cluster triangles | 3 x 8 bit in one u32 | 0.54 MB |
| clusters | 48 bytes: sphere, cone, first vertex, first triangle, counts, bucket | 0.13 MB |
| parts | 64 bytes: 3x4 matrix, mesh, material, flags, sphere radius | 0.62 MB |
| placed clusters | part, cluster, 8 bytes | 0.18 MB |
| sums and visible list per view | 8 + 8 bytes a placed cluster | 0.37 MB |
| index list per view (also INDEX) | u32, 3 per triangle | main 13.3 MB, two shadow maps 6.7, mirror 13.3 |
| args (also INDIRECT) | 5 x u32 per bucket and phase, **all in one buffer** | under 4 KB |

About 28 MB without the mirror, 42 with it. Largest binding 13.8 MB (Vivec) of 128 MiB allowed. At most 6 storage buffers in a compute
stage, 4 in the vertex stage, of 8. Main thread per frame: 256 bytes per view plus moved parts (64 bytes each).
Args in one buffer matter: Chrome checks indirect draws with one hidden dispatch per buffer; 412 draws in separate buffers cost 3 ms
of a 6 ms pass, in one buffer 10 us, in a Chrome developer's test [4]. That time is not in timestamp queries.

## Settled with the lead
- For both designs: a group is a chunk or one object, slots are stable, removed means off and never shifted, all arguments lie in one
  buffer, the order is always the same, and a CPU cull that writes the same list is the reference.
- The hidden test is not built in step 1. The depth stays the scene pass's own; the new path draws after the sky, before the old solids.
- *Instance number:* (b) needs none. Recorded draws take an instance-rate attribute, set once per group. `indirect-first-instance` is in
  the source of all three browsers [3][5] and would not save Safari's extra draws, because the vertices are in vertex buffers anyway.
- *CPU or compute first, in (b):* compute, because the index list needs a dispatch anyway and the cull then adds none of the main thread's
   time. The CPU cull exists too: it is the reference of the host tests and a switch (`?wgencull=cpu`) that writes the same list.
- *Section size:* (b) records nothing per section.

**Not ready:** a group is claimed only when its data is uploaded and every pipeline it needs exists; until then the old path draws it.
The same when the device has fewer than 4 storage buffers in the vertex stage: a core device has 8, a compatibility device 0 by
default [6], and our engine asks for core.

## Needed from the others
- **world:** parts, meshes and moves as above, stable part numbers; a removed part gets the flag "off", never a shifted number.
- **material:** the bucket of a material (pipeline + array) and its layer; until arrays exist a bucket is a material: 249 draws, not 29.
- **thread:** nothing waits for a readback.

## What can kill it
Vertex work from storage buffers on integrated chips (105k to 202k vertex runs a frame after clusters, unmeasured); the compute
to draw barriers on tile-based chips; coplanar surfaces that today's order decides the other way. The test page decides.

## Step 1, what is built (off unless `?wgen=1`; never run in the engine)
**The view test**, `gen/gen_cull.hpp`, `ViewTest`: takes `WorldChanges` and a `View`, asks `World::takes(slot)` what the new path draws in this
frame, and gives `GroupsInView` and the list of (slot, part) in view. It is also the reference for a compute cull.
- Host test `test/gen_cull_test.cpp`: 600 random views of 300 groups (main, mirror, shadow) against a cull by box corners in clip space,
  and the edges: used slots, old handles, moves, empty boxes, boxes across the eye.
- Run once outside the repo against OSG's own `CullingSet`: 2000 views, 290,094 parts in view, none differs; the range agrees to 1e-11.
- The scene camera culls by the sides and the far plane, **not by the near plane** (`renderingmanager.cpp:491`). `osg/gen_view_osg.hpp`, `viewOf(cv)`,
  takes the planes from OSG's visitor, so nobody has to remember it. Its projection is OSG's, not remapped for the pass.
- OSG's "pixels" are not the screen's: at 1080p and 60 degrees an object counts for 1.3 times its width, so "3 pixels" cuts at 2.3.
  A cull in WGSL must use the same formula. The table above does.

**The walk of the main scene**, `MainSceneWalk` in `mwshadowtechnique.cpp`, round each of the four walks: takes the claimed bit off the scene
camera's mask for that walk alone, then calls the view test once and widens the range today's shadow maps are fitted to. It must stay ahead
of `Frustum frustum(&cv, ...)`: the sun's base map is fitted to that range as well as the crop (found by part shadow).
- `server/test/wgenwalk2590.test.ts` runs the class on the host and checks its four places.
- With "compute scene bounds = primitives" claimed shapes still count as boxes, so the range can be a little larger. We ship "bounds".
- The bench's hidden kinds do not reach the view test: hiding statics and `?wgen=1` together would still show the claimed ones.

**The arguments**, `gen/gen_draws.hpp`, `DrawList`: one place per part, fixed while its group is in; `show()` sets 1 or 0 instances and names the
one range to write. Part thread owns the buffer and records the draws (`gen/gen_record.*`). Host test `test/gen_draws_test.cpp`: 1500 frames of
coming and going; a buffer that gets only the named ranges holds exactly what is in view.

## The test page
`wasm-build/webgpu/gen/thread-test/indirect-draws.mjs`, a module for part thread's page, which runs it on the main thread and in a worker.
- Recorded: 1194, 1764, 2000 and 8000 draws in bundles of 14, all visible and half; 1764 also with a quarter visible, as in the game.
- Compacted: 249 and 29 draws, compute included, 285k and 352k triangles, all visible and half; 29 also with a quarter.
- 1 and 4 samples, and an empty pass as the zero line. Main thread, GPU and, through the host's `/proc` reading, GPU process apart.
- It first draws each case into a texture, compares the pictures of the two ways and checks compute's arguments against the CPU's. A
  case that is wrong gets no times, and neither does a software adapter.
- Run on 2026-12-22 on software adapters, Chromium 159 and Firefox 161: all 38 cases right, no WebGPU error; the two ways differ in at
  most 0.004% of the pixels in Chromium and 0.24% in Firefox. Firefox names no adapter, so the host has to.
- Its scene is made up: patches of 64 triangles, one light texture read. It weighs draws and vertices, not our shader.

## Sources, read 2026-12-22
Specifications: [WebGPU, draft of 2026-11-16](https://www.w3.org/TR/webgpu/): [drawIndexedIndirect](https://www.w3.org/TR/webgpu/#dom-gpurendercommandsmixin-drawindexedindirect),
[limits](https://www.w3.org/TR/webgpu/#limits), [usage scopes](https://www.w3.org/TR/webgpu/#programming-model-synchronization) (a buffer written by a dispatch may
be the index buffer of a later pass). Multi-draw is in neither the draft nor the editor's draft;
[Chrome](https://developer.chrome.com/blog/new-in-webgpu-131) has it behind a flag as a non-standard feature.
1. [Dawn, CommandBufferVk.cpp](https://github.com/google/dawn/blob/main/src/dawn/native/vulkan/CommandBufferVk.cpp), `ExecuteBundles`. Chrome's D3D12 and Metal paths were not read.
2. [wgpu, bundle.rs](https://github.com/gfx-rs/wgpu/blob/trunk/wgpu-core/src/command/bundle.rs): "render bundles just replay the commands".
3. [WebKit, RenderPassEncoder.mm](https://github.com/WebKit/WebKit/blob/main/Source/WebGPU/WebGPU/RenderPassEncoder.mm), `clampIndirectIndexBufferToValidValues`; [HardwareCapabilities.mm](https://github.com/WebKit/WebKit/blob/main/Source/WebGPU/WebGPU/HardwareCapabilities.mm).
4. [Indirect draw best practices](https://toji.dev/webgpu-best-practices/indirect-draws.html).
5. [Dawn, IndirectDrawValidationEncoder.cpp](https://github.com/google/dawn/blob/main/src/dawn/native/IndirectDrawValidationEncoder.cpp); [Firefox, Adapter.cpp](https://github.com/mozilla-firefox/firefox/blob/main/dom/webgpu/Adapter.cpp).
6. [Compatibility mode](https://github.com/gpuweb/gpuweb/blob/main/proposals/compatibility-mode.md), section 18; [the limit](https://www.w3.org/TR/webgpu/#dom-supported-limits-maxstoragebuffersinvertexstage).

Read 2026-12-23, for the compacted draw:
7. [Mesa, radv_nir_lower_vs_inputs.c](https://gitlab.freedesktop.org/mesa/mesa/-/blob/main/src/amd/vulkan/nir/radv_nir_lower_vs_inputs.c): attributes become `load_typed_buffer_amd` / `load_buffer_amd`.
8. [Mesa, agx_nir_lower_vbo.c](https://gitlab.freedesktop.org/mesa/mesa/-/blob/main/src/asahi/lib/agx_nir_lower_vbo.c): the same for Apple chips under Linux. What Apple's own driver does was not read.
9. [Mesa, genX_shader.c](https://gitlab.freedesktop.org/mesa/mesa/-/blob/main/src/intel/vulkan/genX_shader.c), `VERTEX_ELEMENT_STATE`.
10. [WebGPU, limits](https://www.w3.org/TR/webgpu/#limits), read in the editor's draft.
11. [Mesa, genX_cmd_draw.c](https://gitlab.freedesktop.org/mesa/mesa/-/blob/main/src/intel/vulkan/genX_cmd_draw.c), `load_indirect_parameters`, called once per draw. Chips with `has_indirect_unroll` ([intel_device_info.c](https://gitlab.freedesktop.org/mesa/mesa/-/blob/main/src/intel/dev/intel_device_info.c)) have a command for it; the A750 (DG2) is not among them.
