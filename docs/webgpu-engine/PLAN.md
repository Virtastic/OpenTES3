# The WebGPU engine rebuild: plan

Ordered by the maintainer on 2026-12-22. Target: the look of a modern remaster at a better frame rate, with the
original textures and models. Branch `ot3-fan-wgen`. **Nothing of this goes into the release of 2026-12-25.** The work goes on now (order of the
maintainer, 2026-12-23), beside the release, off by default (`?wgen=1`).

**Since 24 December 2026 the work is on `ot3-jan-wgen`** (from `ot3-january`), one worktree, three people: the lead has step 1, the sun's still
casters and the shared files; one agent has the ground, leaves and cut-outs; one has lamps in clusters and lamp shadows. The branches named
below (`ot3-fan-wgen*`, `ot3-fan-b7-*`) are where the designs came from; nobody commits there any more. **Still true: nothing of the new path has ever
run in the engine.** The first evening is one script: `wasm-build/wgen-evening.sh` (`GATE-STEP1.md`, "The first runs").

## Why
Today OSG walks its scene graph every frame, and a bridge (`wasm-build/webgpu/osg/osg_wgpu_bridge.cpp`) turns each
drawable into a WebGPU draw. Measured on the laptop on 2026-12-01 (docs/WEBGPU.md, round 10): the page's main thread is
flat out, nobody waits for the GPU. In a Balmora-like street, cull takes 7.4 to 9 ms, the WebGPU draw part 14.7 to 18.7,
the rest 10 to 12.5. Those numbers are old (rounds 11 to 13 came later): the bench agent measures them again first.

### What the frame costs now (by reading; the lead, 2026-12-22)
Noon street of the profile of 2026-12-01, 1762 draws, high tier, ms of the main thread a frame:

| part | measured 2026-12-01 | expected now, **computed; not confirmed, see below** |
|---|---|---|
| cull | 7.4 | about 5 to 6: the light lists and the state above the scene no longer rebuild OSG's draw tree (OT3-1065 SG1, finding 1320) |
| WebGPU draw | 14.7 | about 9.6 to 10.5: kept draws, shared frame and light blocks (rounds 11 to 13), findings 1321 and 1322 |
| everything else | 10.5 | about 10: of it Lua's update 4.3 (its name inferred from the symbols), mechanics 1, sound 0.9, update traversal 0.7 |

- So cull and draw are about 15 to 16.5 ms of a frame of about 25 to 27, **8 to 9 us a draw**, of which about half is
  the walk through OSG. Trimming a draw further gives fractions of a microsecond; not visiting it gives all of it.
- **The only browser numbers since then do not confirm this.** Harness run of 2026-12-22, build e737b718, Seyda Neen, high tier:
  1685 to 1725 draws, 1204 to 1240 of them kept (about 72%), draw + submit **37 to 38 ms** a frame in the steady stretches.
  That is four times the model. The machine was shared with many other jobs (load average 80 to 93 on 32 cores, read two hours
  later), so the time cannot be split into work and waiting. What it does show: kept draws do take effect in the browser.
  That build also lacks findings 1320 to 1322, and so does fa9f1157 (checked in git): **neither is a baseline.** The first that can be one is the next.
  Until the bench has measured on an idle machine, the middle column is the only cost anybody may quote.
- **What the rebuild cannot give:** the other 10 ms. With cull and draw at zero this view is still about 100 fps on
  this laptop, and Lua is then the largest single part. Part scripts (OT3-1063 agents) is as important as this plan.
- **What step 1 can give** is the share of the draws it claims. Shadow and water passes, ground, actors, cut-outs and
  animated objects stay on the old path. Nobody has that count. If solid statics are half the draws of the frame,
  step 1 saves about 7 ms of it; if a fifth, about 3. The bench and world parts count it **before** the code is written.

## What changes and what does not
- **Changes:** how the picture is made when the renderer is WebGPU.
- **Does not change:** game rules, scripts, physics, animation timing, multiplayer, the server and the sim peer. The
  WebGL2 renderer stays as it is, as the fallback. The picture of step 1 must be the same as today's.
- Original textures and models only. Nothing upscaled, redrawn or from third parties. Anything worked out from the
  retail files is worked out on the player's machine; none of it is in the repo or on the server.

## What browsers allow (read 2026-12-22; check again before you rely on it)
- `indirect-first-instance` is an optional standard feature. **Multi-draw-indirect is not standard** (Chrome has it behind
  a flag). **Bindless textures and sized binding arrays are drafts** that browsers must not expose.
- Default limits: 4 bind groups, 16 sampled textures and 8 storage buffers per stage, 256 array layers, 128 MiB per
  storage binding. Compatibility mode may have no storage buffers in the vertex stage.
- Not settled by documentation: WebGPU calls from an emscripten pthread, OffscreenCanvas with emdawnwebgpu, sharing GPU
  objects between workers, and which optional features Firefox and Safari have. **These need a small test page.**

## The way it is drawn (changed by the lead)
The first plan was compute culling into compacted lists, one draw per bucket, textures in arrays. Step 1 does less,
because the code says less is enough:

- Outdoors the solid statics **are already merged**: every paging chunk, those of the active cells too, joins its
  objects by material (`ObjectPaging::createChunk`). Most shapes then occur once. Instancing would buy memory, not draws.
- What costs the main thread is its work per draw, not the draw. A **render bundle** is recorded once, when a chunk
  enters, and run with one call. Binding a texture group per draw inside it costs the main thread nothing per frame.

So in step 1: bundles of `drawIndexedIndirect`, one per part; each frame the CPU tests some thousand bounds and
writes one buffer of arguments (0 or 1 instances). No compaction, no texture arrays, no second copy of textures or
vertices: the bundles use today's arenas and texture cache. Compute culling and one draw per bucket stay the next
step up, behind the same argument buffer. They come if the test page shows that the GPU process pays too much for
thousands of small indirect draws. **That is the largest unknown of this plan.**

### One frame
1. Update, as today. World hands over what entered, left and moved (most frames nothing).
2. OSG's cull, as today, without the claimed groups: they carry a node mask bit of their own. **Every camera's mask has
   the bit, the main one too**; it is taken off only while the main scene is walked, in the four places where
   `MWShadowTechnique::cull` does that (shadows on, off, and its two early returns). The sun's cameras take over the
   mask the main camera has, so a bit missing there would take the claimed statics out of the sun's maps as well.
   Shadow, water, map, rain and pick cameras draw them the old way.
3. New: matrices per group in view, the frame's lights in view space, the arguments. Four buffer writes.
4. Passes in today's order. In the scene pass the sky comes first (bin -1), then a drawable of our own in bin 0 ends
   the batched replay, sets the viewport, runs the bundles and forgets the encoder's bound state. The old path's
   opaque, cut-out, water and transparent draws follow into the same colour and depth.
5. Post-processing, interface, submit, as today.

### When it does not work
A group is claimed only when its pipelines, textures and vertices are on the GPU, and changes sides between two
frames, whole. Leaving the bit on during that walk returns everything to the old path in the next frame:
that is the fallback for any failure, and the live switch for pictures of the same instant. A lost device leaves
nothing to save: OSG still has it all.

### Shadow maps in step 1
`MWShadowTechnique::cull` fits today's maps to the nearest and farthest box the main cull saw. Claimed boxes are missing there.
Between `cullShadowReceivingScene()` and `computeNearPlane()`, for the scene camera only (tested by name; other cameras
still cull the claimed groups themselves):
- the new path tests its groups and boxes (the view matrix is final by then). Where no shadow cull runs, it does so later.
  So the view test comes **before** the matrices of step 3 above;
- it takes the smallest and largest depth of the boxes in view, by OSG's rule (box corners by depth, boxes wholly behind the
  eye left out), and widens the visitor's calculated near and far planes with these two values;
- it does **not** call `updateCalculatedNearFar(matrix, box)`: that takes its corners from the matrix last pushed, not
  from the one passed, and is wrong for a rotated object (checked in OSG's source; found by part shadow);
- small features are tested on the group's sphere, boxes only against the view, as OSG does;
- the main view is tested against the sides and the far plane, **not the near plane**, as today's scene camera; and "3 pixels" are OSG's
  pixels, about 2.3 on the screen at 1080p and 60 degrees. `gen/gen_cull.hpp` (part cull, host-tested) is the reference for both.

Our own drawable in bin 0 has an invalid box and culling off, or it would feed the range itself. **To check:** near and far of
`__omwShadowStats` (test builds) must be equal on both sides at the same instant. The size of the maps proves nothing: it only grows
within a session, so one box too large would hide the fault on both sides of the live switch.

### What stays of today's renderer
| piece | in the new path |
|---|---|
| vertex and index arenas (`wg_arena.hpp`) | shared, same bytes. An arena that grows is another buffer: bundles that name the old one are recorded again |
| pipeline list, async compile, prewarm | shared; new layouts mean new entries. The list is by shader content: a change of a shader (OT3-1249's lighting text in objects and ground) makes its records stale, and s2096 with `pipeline-list.mjs write` has to follow the bake |
| frame block (round 12, 512 bytes, full) | shared as it is |
| texture cache, samplers | shared; the epochs that refuse kept draws also say which bundles to record again |
| kept draws (rounds 11 to 13) | old path only; needed until step 3 is done |
| device loss, limits, error scopes, GPU timers | shared |
| the hidden WebGL context | untouched. It goes when the last draw leaves OSG, not before |

### What could kill it, and the answer so far
| question | answer |
|---|---|
| Transparent sorting | stays on the old path until step 3; it sorts back to front across objects, so it cannot be drawn half by each |
| Values that scripts or effects change (transparency, glow, colour) | the group is unclaimed while one is on it. Step 3 needs a per-group block for them |
| Fades and visibility per character (phases, ghosts) | the page shows one character's world, so a hidden object is simply not in the lists; a chunk is made again when a reference changes, as today. Ghosts are actors: old path |
| Distant paging | chunks enter and leave like others. While crossing cells much enters at once: recording must be spread over frames, and a group waits on the old path |
| Surfaces lying on each other | matrices come from the CPU as today, per group, and the shader keeps today's expressions, or old decals flicker on new walls. **To be shown in pictures, not argued** |
| Shadow maps fitted to what the main cull saw (found by part shadow) | the new path widens the visitor's near and far by its own boxes in view, see "Shadow maps in step 1". The way out: a fixed range on both sides of the comparison |
| Two copies in memory | none for textures and vertices. New: about 0.3 KB a group, 20 bytes a part, the bundles themselves (unknown, the test page tells) |
| 16 textures a stage, uniform limits | as today in step 1: same bindings |
| GPU process and Firefox: cost of bundles | **unknown; test page first** |
| The share of draws step 1 claims | **unknown; counted first** |

### The contract
`wasm-build/webgpu/gen/gen_types.hpp`, **frozen for step 1 on 2026-12-22 (version 1)**. A group is what has one light list
today (a paging chunk, or one object), so nobody drops a lamp that is lit today. A light is 80 bytes, the first 64 in today's order.
Lights are at most 512 a view. Storage in the lit fragment stage is the lights and one list, whose place clusters take in
step 2; two 3D textures and one sampler are reserved for bounced light. The new path reports
`__omwWgen = { on, why, draws, instances, tris, cullMs, encodeMs }`. Later parts' needs are written down in their pages
(`SHADOW.md` on `ot3-fan-b7-lampshadow`, `people.md` on `ot3-fan-b7-people`); fields that cost nothing now are in: who casts a
shadow, and the one light a group ignores. Grass (`docs/graphics-overhaul/grass-made-on-the-gpu.md` on `ot3-fan-b7-grass`) needs
nothing from step 1; in step 3 it asks for one compute step before the scene pass, the ground's heights as drawn, and the
eye as a cell plus the rest inside it, which every part working on the GPU far from the origin will want. Hiding is always the game's decision on the CPU. 

Settled with part material (`material.md`, 2026-12-22):
- A second frame block (96 bytes) takes the values of today's material block that follow weather, hour and place. Shadow maps and sky
  get bind group 2, or one new map would void every material.
- The material's block is a uniform in bind group 1 beside its textures, not a storage array: a chunk holds many materials, so a
  number per group cannot name them, and bind group 1 changes per material anyway.
- The group's number is an instance-rate attribute, bound once per group. No optional feature is needed.
- Matrices are multiplied on the CPU in 64 bits as today. Step 1 has some hundred chunks, not 14,000 objects, so this is cheap, and
  the inputs of the shader are then the same bits as the old path's. Every vertex module marks its position `@invariant` since OT3-2593
  (`8caf6d38c`), the copies keep the mark, and `gen-wgsl.mjs` refuses a module without it. WGSL then promises equal depth between two
  shaders whose steps match, and they do, by text. What it does not say in so many words: whether the same matrix from another kind of
  buffer counts as the same input. The pictures decide. Origins near the player are for the day the GPU multiplies.
- Dark, glow and environment maps stay on the old path (86 of 29,612 solid drawables in all meshes).
- **The 16 slots between the stages are the tightest limit.** Step 1's modules use 15 at most, the group's number included. But three of
  today's object vertex shaders already use all 16 and twenty more use 15 (counted on the bake of 5b735985e, `limits.md` from
  `ot3-fan-wgbake`), so in step 3 the maps that are left do not fit as they are. One slot can be won by putting `passClipDist` into the fourth
  part of `passViewPos`; the shader written for step 2 should pass the group's number and fetch the rest from storage.
- The light list of a group is chosen by world, with today's selection (`LightCut::select`, held ids) and in today's order, by light
  id. It can be kept in world space, because the choice depends on distances only; the lead hands out the lights in reach.

- Binding numbers. Group 0: 0 frame block, 1 second frame block, 2 group matrices, 3 lights, 4 group lights. Group 1: 0 the material's block,
  then a fixed place per map. Group 2: shadow map 0 at 0/1, shadow map 1 at 2/3, sky at 4/5. Vertex input 7: the group's number.
- Built and host-tested, in no engine file: `gen/gen-wgsl.mjs` (84 programs of today's bake with the new bindings, every function byte for
  byte today's) and `gen/gen_material.hpp`. 124 programs stay on the old path (other maps, moving textures).
- A texture that goes while a bundle names it: proposal in `material.md`, no veto any more. Its lifetime belongs to another agent until
  the release, who is asked before anything changes.

Settled with part world (2026-12-22, counts computed by `gen/tools/scene-count.mjs`, not compared with the engine):
- The claimed mask bit goes on **each solid child** (no node is added; changed by part world, 23 December); the parent keeps Mask_Static or Mask_Object, so water detail, `tw` and the maps still tell
  them apart. The masks that must learn the bit are those that name the kinds they want: outdoor shadow casting, both water passes, the
  local map's camera **and the visitor that measures a room for its map** (`requestInteriorMap`; without it a room's map is cut to what is
  not claimed), rain. The main camera, shadow receiving and picking take everything but a few kinds and have it already.
- `tw` and the loading screen hide kinds in the main camera's mask, and the claimed groups are no longer asked there. So our drawable
  hangs under the scene root (a loading screen then skips it) and draws a group only if the view's mask has the kind of its parent.
  The kind is **read from the parent's node mask** when a group is claimed, not inferred from chunk or live object: a live static, door or
  activator is Mask_Static too (`mwclass/static.cpp`, `door.cpp`, `activator.cpp` set it after `Objects::insertModel`).
- What is in the scene is taken from the main camera's paging view, not from the chunks that exist: the cache holds others too.
- A subtree that is only partly solid (a lamp) comes along with its solid children; the others stay on the old path. Every effect, animation or script on a group unclaims it;
  64 claimed groups a frame are checked again, and a mismatch goes back to the old path and into the log.
- **Share, by count of parts in all directions:** active chunks 78 to 89%, distant chunks on high 78 to 85%, live objects outdoors 13 to 65%,
  Guild of Mages 71%. So most static draws of the main pass can move. Their share of **all** draws (shadows, water, ground, people)
  is still the bench's to count.

Built and host-tested, in no engine file: `gen/world_claim.hpp`, `gen/world.hpp`, `gen/world_lights.hpp`. What they ask of the others:
- **Order within a frame:** the main scene is culled (the paging view names its chunks), `setChunks()`, the view test, the shadow maps' range,
  the matrices. The view test takes only groups for which `takes(slot)` is true.
- In `WorldChanges`, `everythingLeft` comes first; after it the order does not matter.
- Lights are chosen with the sphere of the whole chunk, leaves included, as today; world keeps it. `Group::sphere` is that of the claimed part.
- One matrix per group: a live object whose shapes have places of their own inside it stays old. Counted: none in
  Balmora, Vivec, Seyda Neen and the Guild of Mages, because still places are flattened into the vertices when a mesh is loaded. Mods may bring some.
- Rocks or window panes as groups of their own would cost little: at most 25 more parts for rocks within 4000 units, 11 for panes (computed,
  three towns, of 868 to 1056). What building the chunk again costs is not in that.

**Skin light** (part people, step 3, off by default; `people.md` on `ot3-fan-b7-people`): the light function takes a wrap width per call, 0 is
today's light. What changes per person and frame (the eyelids' weight) is in the actor record, never in the material, which people share.
The fragment stage reads that record by the number it is already handed, so no further slot between the stages is needed.

**Ground** (part terrain, step 2; `docs/graphics-overhaul/ground-in-one-pass.md` on `ot3-fan-b7-groundblend`): a kind of its
own, not a group with parts. One material, one instanced indirect draw of patches, data per cell, textures in arrays. Counted: today
102 to 132 ground passes in a view; at most 8 textures on 99.98% of the quarter cells. Computed: 16 MB for 84 cells, and today's composite maps go.
- Low gets no height, no relief and light at the vertices; computed to be no slower than today. If the bench finds it slower, low keeps today's ground.
- It draws after the solid objects. The hidden test of part cull then needs the order: solids seen last frame, ground, pyramid, the rest.
- The step 2 shader gives light as a function of place, normal and colour, so that ground and objects share it.
- Rocks that meet the ground softly need two more textures in the object shader and a mark per group. There is room for the textures
  (6 of 16 used). The place of a fragment must come from what is already handed over: 15 of the 16 slots between the stages are taken.

**So that step 4 stays possible** (part thread; rules for new code in `gen/` from now on):
- the view test, matrices and draw arguments are functions of the retained scene and a View: nothing from OSG, nothing global. The one
  exception is the view test inside OSG's cull, and it ends with today's shadow maps;
- no clock, setting, random number or value of the page is read while drawing, and no file is opened: such values come with the frame.
  What the page sets or reads (`?wgen=1`, `__omwWgen`, `__omwWgenShow`) goes through the lead's glue on the main thread;
- nobody asks a question that needs its answer in the same frame. In step 4 `Answer` gets a frame number and uploads get a struct with a release.

**Finer shapes** (after step 1): `Part::finer` and `Refine` are reserved, empty in step 1. **Nobody needs
them at present:** gear was looked at with its textures on (OT3-2612) and armour and creatures gain little; only the weapon in the player's own
hands does, as one ordinary mesh made before it is first drawn, on the old path like all of the first person. Rounder outlines (OT3-2501) are
made inside the chunk. The fields cost nothing and stay; nobody builds switching between levels before somebody needs it. A level may share the original's vertices or bring its own; should cull's compaction win, it brings its own.
- **Finer rocks and caves are dropped** (2026-12-22, `world-shape.md` on `ot3-fan-b7-worldshape`): built and drawn on the host, hardly visible with
  their texture on, even at 20 to 80 times the triangles. So rocks stay in merged chunks as today. Better normals for buildings stay
  (OT3-2609); they are made as a mesh loads and need nothing from the new path. Unevenness in the light per pixel is what might help
  rocks: a question for part material after step 1.
- Shadows follow the level in the picture (part shadow, computed from today's bias, `SHADOW.md`): a finer surface more than 1 unit inside the
  original would stand in the original's shadow, dark patches on a lit surface. A shape may let the original cast only if it never lies
  more than 0.5 units inside it. The old shadow path casts originals only, so until step 2 every finer shape has to keep that limit.

**Open, and decided by the test page:** recorded draws (above) or part cull's design (`cull.md`): objects kept apart, triangles
compacted by compute into one index list per bucket, vertices from storage. Computed for Balmora: 249 draws in the main view,
29 once textures sit in arrays (not in step 1), against 1194 recorded draws of objects kept apart; of today's merged chunks 1764
are recorded round the player and 431 are in view (median; 659 at most). It is a new vertex path, unmeasured on integrated chips, and about 27 MB more memory. Fallback either way: the old path.
The depth stays the scene pass's own in both designs. Testing against hidden things waits until the ground is on the new path. World's data serves both: a group can be a chunk or a single object.

## Parts
| part | owns | branch |
|---|---|---|
| **lead** | this plan, the shared types `gen/gen_types.hpp`, the frame graph, handing over between old and new path, merging into `ot3-fan-wgen` | `ot3-fan-wgen` |
| **world** | the retained scene: objects enter at cell load and leave at unload, moves come as changes, no walk per frame | `-world` |
| **cull** | compute culling (frustum, then what was hidden by last frame's depth), buckets, indirect draws | `-cull` |
| **material** | material table, texture arrays, the one lit shader and its few variants, warm-up without hitches | `-material` |
| **terrain** | ground in one pass with all its layers and good transitions | `ot3-fan-b7-groundblend` |
| **light** | many lights per view (clusters), bounced light | `ot3-fan-b7-bounce` |
| **shadow** | sun, moon and lamp shadows from the new lists; shadows that hold still | `ot3-fan-b7-lampshadow` |
| **people** | skinning on the GPU, many people in one town, skin light | `ot3-fan-b7-people` |
| **plants** | grass and plants as instances made and culled on the GPU | `ot3-fan-b7-grass` |
| **thread** | the picture on its own thread | `-thread` |
| **bench** | baseline, budgets per tier, the comparison that decides | `-bench` |

**Who works now** (fewer hands until the contract holds): lead, world, cull, material write step 1. Bench counts and
measures. Thread writes one test page (WebGPU on another thread, and bundles against one compacted draw) and then
waits for step 4. Terrain, light, shadow, people and plants send half a page of needs and go on with their own work on
today's renderer.

## Steps, each with a gate
0. **Contract** (first): each part sends the lead a one-page design with what it needs from the others. The lead writes
   `gen_types.hpp` and freezes it. Nobody builds against a type before that. The bench agent measures today's Balmora.
1. **Balmora, solid statics.** `?wgen=1`, off by default. The new path claims solid static objects; the old path draws the rest
   into the same colour and depth. Before the code: the count of claimable draws, and the test page. If less than a
   quarter of the frame's draws can be claimed, shadow passes come into step 1 or the order of the steps changes.
   **Gate:** same picture, and cull + draw on the main thread clearly lower on the same machine and view: at least 25% at
   Balmora street on low and on mid, no tier or view slower, and the whole frame must fall with it. The bench writes the
   exact terms down before there are numbers (`GATE-STEP1.md`). First measurement: hide the solid statics in the main view.
   If that saves less than 25% of cull + draw, step 1 cannot pass as it is cut, and the cut changes before the work. The maintainer sees the numbers and says go or stop.
2. **Ground, leaves and cut-outs, many lights, shadows, distant objects.**
3. **People, creatures, plants, transparent things and effects.**
   Creatures too: every piece on a bone is a draw of its own, because models with movements are never merged (`canOptimize`, `x` files). A steam
   centurion is 69 draws, a sphere centurion and a scrib 43, a shalk 32, a skeleton 27; a clothed person 20 to 25. Shadows come on top. Joined by
   texture: 26 or fewer, 23 or fewer, 8, 1, 11 (OT3-3694; counted from the retail files, no time measured: section 4 of
   `docs/graphics-overhaul/creatures-how-they-look.md`, `678f01961` on `ot3-jan-gfxnotes2`). Rigid pieces need one bone per point; weapon and shield
   stay apart (they are swapped), and so does a piece a controller hides.
4. **Own thread, only if it pays.** The test page (`thread.md`, software adapters, Chromium and Firefox) shows that it works, but GPU objects
   cannot be shared between threads. Old and new path share one picture, so both stay on the main thread until the last draw has left
   OSG, and then everything moves at once. It hides no stall, because camera and input come from the main thread. It can win at most
   what drawing still costs there after step 3: that number decides. Not yet owned by any part, and needed first: interface, sky, water,
   particles, maps, the inventory figure, post-processing.
5. **Spend the gain:** steady lamp shadows, bounced light, thick grass, longer views, per tier.

Low tier: every step must be no slower there than today. Integrated graphics count, not the desktop card.

## Rules
- Own branches only. Do not commit to `ot3-fan-hf15scen` or `OpenTES3`. The lead merges `ot3-fan-hf15scen` into `ot3-fan-wgen`; the parts merge
  `ot3-fan-wgen`, never the integration branch, so that everybody builds on the same engine.
- New code goes into `wasm-build/webgpu/gen/`. Changes to today's files are small, behind the switch, and go through the lead.
- One agent owns one file. Need something in another part: ask its owner.
- A failure of the new path falls back to the old WebGPU path, not to WebGL2 and never to a black picture.
- No bake, no docker, no card without a slot from the coordinator. The release comes first on the card and the machine; writing does not wait for it.
- Everything computed goes through `~/opentes3-work/bin/room.sh`. `wasm-build/webgpu/*.cpp` and `gen/*.cpp` are compiled for real (emcheck) by the
  coordinator only: send the lead a hash, the lead asks once for all.
- Numbers say measured (where, when) or computed. "Never run in the engine" is said plainly.

## Step 1 may be cut too small (computed, 2026-12-22)
In view at the median, step 1 can take 431 draws from the main pass in Balmora on high (Vivec 605, Seyda Neen 527), 255 on mid, 221 on low.
How much time that is, nobody knows. Frames of 2026-12-01 had 1477 to 1762 draws, but on another build, before kept draws, so a quotient
of the two is only a warning: it comes out near a quarter, and **the gate asks for 25% of the milliseconds.** The real share may well be lower:
still solids are the draws most often kept, so they are cheaper than the average draw. Low draws no static object into its shadow maps, so
there the main pass is all there is to take.
- Pass 329 of the graphics notes reckons 27 to 29% for Balmora on high from a kept draw's own cost (about 6 us recording and 4.2 us cull, idle,
  computed, the cull part from before finding 1320). Two ways of reckoning end at the edge of the gate; neither is a measurement.
- The 340 to 380 draws a frame that e737b718 did not keep outdoors: probably merged pieces of the town, so **still solids, the very thing step 1
  takes** (finding 1422, `66acd1393` on `ot3-fan-b4-wgdevice`, fixed on the host, in no build). Pieces merged from one mesh shared one table of
  kept draws and refused each other every frame. This plan said before that still solids do not fit; that was wrong. That it is these
  draws is still a conclusion; `draws not kept a frame` and `?wgcount=1` of a build with the fix tell.
- **So the gate is measured on a build with finding 1422.** Without it the statics cost more than they need to, and step 1 would be credited
  with a saving that the fix brings alone (about 1.5 ms on high, computed there). With it step 1 has less left to save.
- **What decides:** the bench's boot that hides the solid statics (`omw_debug_hide_mask`), in milliseconds of cull + draw. The count
  (`?wgcount=1`) then says where they were spent. On the next build, not on fa9f1157.
- **If that saves less than the gate asks, step 1 also takes the static casters of the sun's maps** (mid and high). They are drawn from the same
  lists, with a pipeline without a fragment stage; part shadow has the design (`SHADOW.md`, "How old and new casters share a map").
- Not before the count: it brings two more views and a second set of recorded draws, and it would be wasted if the main pass is enough.

## Before the bake that decides the gate
Finding 1422 (`66acd1393`) comes in with the integration branch. `osg_wgpu_bridge.cpp` then conflicts in two places beside the bench's counter;
both sides stay: in `RecorderCallback` the member `countAs` and the functions `owner()`, `original()`; in `Terrain::WebGpu::onCull`
`if (Scene::instance().ready()) ownRecorder(drawable);` in place of the old two lines, then the `if (counting())` block. (From the bench, tried
with `git merge-tree`; not compiled. Check: syn-hooks with clang, `scenekeep.test.ts`, the bench's tests.)

**When `ot3-jan-merge` joins (OT3-3608 `?nearchunk=2`, OT3-3611 `?roommerge=1`, both off; 2026-12-25):** with `?wgen=1` both do nothing, or
step 1 is measured on other pieces than today's. Add `&& !SceneUtil::WGen::hooks()` to `FixedThings::nearSquaresOn()` and `FixedThings::roomsOn()`
(`apps/openmw/mwrender/fixedthings.cpp`); nothing else asks the two switches. Not done yet: that file is not on this branch. After step 1's numbers
their squares can go onto the new path if whoever builds them calls `chunkMade()`.

## Who writes which piece of step 1 (2026-12-23)
Engine files are open. With the switch off every hook does nothing, and today's picture and cost are unchanged.

| piece | who | files |
|---|---|---|
| the switch, `__omwWgen`, `__omwWgenShow`, the claimed bit and the masks that learn it; the hooks' header; the object that owns World, ViewTest and the draws; matrices, both frame blocks, lights in reach; the drawable in bin 0; hand-over between old and new path; link script | lead | `openmw/components/sceneutil/wgen.hpp/.cpp`, `mwrender/vismask.hpp`, `wasm-build/webgpu/osg/gen_glue.*`, `gen/gen_frame.hpp` |
| from OSG nodes to `Source` and `Seen`; the hooks where objects and chunks enter, leave, move and change; writing the masks | world | `wasm-build/webgpu/osg/gen_world_osg.*`; calls in `objects.cpp`, `objectpaging.cpp`, `animation.cpp` and the like |
| one helper for the walks of the main scene in `MWShadowTechnique::cull`, the call-back for the view test, the range of today's shadow maps; places and values of the draw arguments | cull | `mwshadowtechnique.*`, `gen/gen_draws.hpp` |
| from a state set to `MaterialDesc`; modules, layouts, pipelines, bind groups on the device; the answers (`Assets`); the bake's line for `gen-wgsl.mjs` | material | `wasm-build/webgpu/osg/gen_state_osg.*`, `gen/gen_gpu.*` |
| what the frame costs with and without, the counters of both paths, the pictures of the live switch | bench | `s2581`, `wgen-bench.mjs`, `gen/wg_count.hpp` |
| the test page's run on a card; then the recording of draws in `gen/` | thread | `gen/thread-test/`, `gen/gen_record.*` |

`osg_wgpu_bridge.cpp` and `wgpu_scene.*` belong to the lead: whoever needs a line in them says which.
The ceiling is measured first, on the first test bake of this branch. Writing does not wait for it; if it says that step 1 is cut too small, what is
written serves the wider cut too.

## Glue
1. The switch `?wgen=1`, `__omwWgen`, `__omwWgenShow`, and `gen/*.cpp`, if there are any, in the link script.
2. The masks that learn the claimed bit; one helper for the four walks of the main scene in `MWShadowTechnique::cull` that takes the bit off for
   the scene camera; the range of today's shadow maps there.
3. From today's state to `MaterialDesc`, and the answers about textures and pipelines (`Assets`); `endFrame()` after the submit; one line in the
   bake for `gen-wgsl.mjs` (3.9 MiB of text, 110 KB packed, says part material).
4. The lights in reach (`LightReach`, `GpuLight`), both frame blocks, the matrices.
5. Our own drawable in bin 0: end the batched replay, run the draws, forget the encoder's bound state.
Not covered by any test until 3 exists: that the engine puts the right value under each name. Pictures decide.

## The page that decides how step 1 draws
`node wasm-build/webgpu/gen/thread-test/measure.mjs`, about 7 minutes (estimated), on this card and on a laptop with integrated graphics.
Only that folder, Node 22 and a browser are needed. Run on this laptop's card on 23 December (numbers in `thread.md`); not yet on integrated graphics.

## Switches (all off by default, all need `?wgen=1`)
| switch | what | the same picture? | notes |
|---|---|---|---|
| `wgen=1`, `wgen=check` | solid still objects; `check` compares materials and draws the old way | yes | `GATE-STEP1.md` |
| `wgenshadow=1` | their shadows in the sun's maps, mid and high; with `wgencut=1` those of leaves and fences too | yes | `SHADOW.md` |
| `wgenground=1` | the ground | yes | `gen/gen_ground.hpp` |
| `wgencut=1` | leaves, fences, other cut-outs | yes | `gen/gen_cutout.hpp` |
| `wglamps=cell` | a pixel goes through the lamps that may reach it | yes | `LIGHT.md` |
| `wglamps=all` | the same without the cut at 32 lamps | **no**, more lamps | question for the maintainer, with pictures |
| `wglampshadow=2` or `4` | shadows of lamps in rooms | **no**, new shadows | the same |

`s2581` measures a switch with `S2581_PARTS=shadow,ground,cut,lamps` and the side `more`. The last two rows stay out of the picture check.

## Changes to the plan
- 2026-12-25, lead: **`?dryroof=1` (OT3-1238) gives the wet surfaces one more texture, `wetCoverMap`, and `gen_material` has no place for it.** Join the branch only
  with 17f5b7f63 (ot3-jan-knows), which names the texture only with the switch on. Without that commit every solid object and the ground stay on the old path. With the switch
  on they do so on purpose: the two are not compared with each other on the first evening. A place in `gen_material` only if the look is wanted for players. By reading, not run.
- 2026-12-25, lead: the same for **`whiteWater` (OT3-1264, ot3-jan-falls)**: a value in the shaders of objects and ground that `gen_material` does not know. **Decided by
  the coordinator (15:29 UTC): it gets a place in the objects' material (the slot `reserved`), and the ground gets a constant 0;** part ground (a1907999f95cef51f) writes both, in the lead's files
  too. No define on the look's side. Until then the shader file stops at that value, on purpose. The third is `layerRelief` of `groundpass` (OT3-1073, ot3-jan-small), baked with the look off too: `groundPrograms` in gen-ground.mjs leaves that program out (part ground). Before every join of a look: `rebuildcheck.mjs` (OT3-2581: eff7eea5a and 86a58b110 together, the
  first alone does not see the lighting files).
- 2026-12-25, lead: **three values more have their place, before their looks join:** `windowGlow` (OT3-1245, 6f079d367) and `flameBreath` (OT3-1240, f22632848), both on ot3-jan-wgen-white
  (head 0940045c9), and `viewmodelShade` (OT3-1211, d1bc72407, ot3-jan-wgen-shade). Read, not compiled, not run; not in this branch until their runs are green. Their lines in `rebuild-knows.json`
  (ot3-jan-knows: dcebe7652, 2479abacb, f86ac7d70) only with or after them. **`rebuildcheck.mjs` compares names, not types:** a branch that makes `viewmodelDepth` a vec3 passes it and stops the
  shader file at the bake, so ot3-jan-ownshadow joins only with fb91433eb (a vec2 again) and not before d1bc72407.
- 2026-12-24, lead, from the review. **The street is kept while the player is indoors**: before, its groups went after 30 frames, and every step back onto it read
  up to 512 shapes inside one cull and recorded for as long as it took at 1 ms a frame. Now 5 minutes and 64 MB of shapes; a chunk ages only in frames in which
  the paging view is walked. A room's lamps, their maps and the recorder leave the kept groups alone. New shapes are read 64 a frame instead of 512. All
  numbers are guesses until the first evening has walked out of a house (`GATE-STEP1.md`). If the maps of a room are others than the street's, the recordings
  are void all the same and are made again outside; only the reading is saved then. That is so in sunless weather and on nights without a moon (the sun's shadows are off
  outside then and on in rooms: `ShadowManager::enableOutdoorMode`). Binding the same maps in both cases would draw the last map's shadows in the rain, so it is no small
  mend: a recording names its bind group for good. The cure would be a second set of recordings. `s2581` measures the door in rain first (`S2581 door rain`). Over the
  64 MB the order of reading decides who stays, not the distance.
- 2026-12-24, lead: **the first step after the release is `wasm-build/wgen-compile.sh`.** The switch does not protect the build. The branch goes onto `ot3-january` only
  after every new file has been through emscripten. Which switch runs first, what is looked at and what ends the evening: `FIRST-RUNS.md`.
- 2026-12-24, lead: lamps by cell pay in towns, not in rooms (counted from the retail cells, not measured): a point in Balmora is offered 0.86 lamps
  instead of 8.7, in Balmora's Guild of Mages 1.97 instead of 2.0. They are no cure for the slow guild hall of OT3-1229, and `wglamps=all` showed
  nothing new in the 8 places counted. So the lamps' part is worth its place outdoors on graphics chips that are short of time; in a
  room it must only not be slower. Numbers: `LIGHT.md`.
- 2026-12-24, lead: leaves and fences are in the sun's maps too, with the picture's bind group for their material and the comparison of today's
  shadow pass. January turned the axis of the shadow map (OT3-3283): the new path takes each map's matrix and planes as they are, nothing to change.
- 2026-12-24, lead: the first four parts stand side by side: sun's casters, ground, cut-outs, lamps. How they fit: a group that a part cannot draw answers
  `Never` and goes back to the old path whole, main view and shadows alike (`JoinedAnswers`); ground on the new path is still cast by the old
  one. Lamps by cell and lamp shadows change shader text and layout for every kind of surface in one place each (`LampOptions`), so they reach
  ground and cut-outs too.
- 2026-12-24, lead: read against what January changed. The shader text is packed (`wgsl/pack`): the copies still come from `wgsl/out`, carry the same
  `content.hash`, and the image check says whether they are of the image's own bake. Storms bring the far plane nearer (OT3-3384): the new path
  takes planes and projection from the same camera in the same frame, nothing to change. Mid shows smaller things far away (OT3-2607): 16 to 48 parts
  more all round, no limit of the new path is near. Chunks near the player hold every level of detail (OpenMW !5470): a model with levels stays old,
  whole, the rest of its chunk is claimed. All by reading and in host tests that have not run yet.
- 2026-12-24, lead: the sun's still casters are written now, before the count (order of the maintainer), behind a switch of their own, so that the first
  evening can measure with and without them.
- 2026-12-23, lead: the page's run on the card says **compacted draws are needed** by the rule written before it: 1764 recorded draws take 5.1 ms
  of GPU time, 249 compacted ones 1.2. The verdict stands. Step 1 is joined with the recorder that exists, because the pictures, the claiming and
  the hand-over do not depend on it, but it cannot pass its speed gate as the final way to draw. Before the compacted recorder is written: the
  ceiling, and a short second run that tells whether the indirect draw or the change of material costs the time.
- 2026-12-23, lead: if draws are compacted, a number beside each vertex names the group (part cull's page in `cull.md`), and then **one vertex
  arena per stride**, not one number buffer per stride as long as the whole arena: 4 bytes a vertex and no unused ones. Not built before the second
  run on the card.
- 2026-12-23, lead: `?wgen=check` claims and reads as `?wgen=1` does, but today's path draws everything, without its kept draws, and each draw
  of the scene camera is compared with the material the new path would use: shader, state, values, maps. First difference of each kind in the log.
  A shape that several materials share is not compared.
- 2026-12-23, lead: loading screens, message boxes, films and screenshots draw without `frameBegins()`; the old path makes those pictures whole.
- 2026-12-23, lead (from part shadow's review of the cull diff): the widening has to stay ahead of `Frustum frustum(&cv, ...)` in
  `MWShadowTechnique::cull`: the base map of the sun is fitted to the calculated range too, not only the crop. Compared on the host with
  OSG's own code, 720 views: the same range as today in all of them, 596 wrong without the widening. Not run in the engine.
- 2026-12-23, lead: `omw_debug_hide_mask` and `?wgen=1` do not go together: the new path does not know the hidden kinds and would go on
  drawing the claimed statics. The ceiling is measured with the switch off.
- 2026-12-23, lead: the work goes on now, not after the release (order of the maintainer). Engine files are open; pieces given out above. Part cull
  takes `mwshadowtechnique.cpp`, which was the lead's; part thread takes the recording of the draws.
- 2026-12-23, lead: the build that decides must hold finding 1422 as well as 1320 to 1322; what the plan said about the unkept draws was wrong.
- 2026-12-23, lead: the claimed bit stays in the main camera's mask and is taken off in `MWShadowTechnique::cull` only. Before, the main camera
  lacked it, and the sun's cameras inherit that mask (`CullVisitor::apply(Camera&)`; the bench met the same with its first hook): every claimed
  house would have lost its shadow. By reading; the pictures of step 1 have to show it (a street at noon, old and new path, same shadows).
- 2026-12-22, lead: step 1 draws merged chunks from render bundles, culled on the CPU; compute culling, compaction and
  texture arrays wait for a measured reason. Claiming goes by node mask. Step 1 keeps today's shader with other
  bindings; the one hand-written lit shader moves to step 2. Two counts come before any engine code. Five parts wait.
- 2026-12-22, lead: the types are frozen for step 1 without the designs of thread and terrain (terrain's came later that day and changed nothing): thread (its page came later that day and changed nothing) is served by the rule that
  everything handed over is a plain copy, terrain comes in step 2. How draws are issued (recorded or compacted) is part cull's
  own business behind the types and waits for the test page.
