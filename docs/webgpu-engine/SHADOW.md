# Shadows (OT3-2576)

The first section is what is written; the rest is the design of part shadow from 22 December, kept because step 3 and people still need it. Lamps:
`LIGHT.md`. "Computed" means worked out from the code or the game files. **Nothing has been compiled or run in the engine.**

## The sun's still casters, as written on 24 December
`?wgen=1&wgenshadow=1`, off by default; mid and high (low draws no static object into its maps). `gen/gen_depth.hpp` (no graphics card, host test),
`gen/gen_depth_gpu.*` (pipelines and draws; used by the lamps' maps too), `osg/gen_sun_osg.hpp` (which map, when), hooks in `mwshadowtechnique.cpp`.

1. **Before a map is walked** the new path says whether it casts for the claimed groups in it. If so, the claimed bit comes off that walk's mask, as in the
   main view. **All claimed groups of a map or none:** one whose depth pipeline is not there yet sends the whole map to the old path for that frame.
   A caster can so never be in both or in neither.
2. **After the walk** the claimed groups are tested against the very planes the old walk had (`local_polytope`, turned into the world), without a test for
   small things, as today. A shadow camera has a paging view of its own, so it walks chunks that the main view does not: its walk names them.
3. **In the pass** the new draws go first, then the old ones. The matrix is the camera's own, worked out in double for each group's origin.

| part of the design | what became of it |
|---|---|
| draws from recorded lists | no: one `drawIndexed` a shape, nothing recorded. A depth draw binds nothing of its own, so a run of shapes needs a pipeline and two buffers once; a recorded list would be made again at each change of what is in view |
| culling on the card | no: on the CPU, as in step 1's main view |
| leaves and fences | with `&wgencut=1`: a second pipeline with the comparison of today's shadow pass, and the picture's own bind group for the material, so textures and filters are never handled twice |
| ground, people | old path |
| polygon offset, depth format, samples | taken from the pass as it is; a change is taken over in the next frame |
| front faces only (a setting) | old path |

**What is counted:** `__omwWgen.sun`: `maps` drawn by the new path, `old` left to today's, `groups`, `draws`, `tris`, `missing`, `ms`. The time is in `insideMs` too.
**What a run must show:** pictures at noon and dusk equal on both sides; `old` 0 after the first seconds; `missing` 0. What it saves: step `casters`
of `wasm-build/wgen-evening.sh`.
**Seen in the code, not on a screen:** the longest frame may come when many chunks enter at once, since each new group holds all maps back until its
pipeline is there. There are few pipelines (vertex layout times topology), so this should end within the first seconds.

## Step 1 needs one thing, although shadows stay on the old path
Today's maps are fitted to what the old path culls: `MWShadowTechnique::cull` fits the base map and each
cascade to the nearest and farthest thing the main view's cull found (`compute scene bounds = bounds`). Once claimed statics leave the main cull,
a view whose far things are all claimed gets a shorter map: computed for mid and high, a scene that ends at 1500 units
instead of the open view fits the far cascade to a quarter to a half of its width, and what lies beyond gets no shadow.
- **Fix (the lead's):** PLAN.md, "Shadow maps in step 1" (`ot3-fan-wgen`). The new path tests its boxes against the view
  anyway; it takes their smallest and largest depth there and widens the scene camera's near and far with them, before `Frustum`
  reads them. Compared with real OSG code on the host (720 random views): the same range as today in every one.
- **Check:** near and far in `__omwShadowStats` are equal on both sides at the same instant. The map size is no check: it
  only ever grows within a session.
- **Way out:** a fixed range (`DO_NOT_COMPUTE_NEAR_FAR`) on both sides. Computed: the map sizes of an open view today.
- The shadow cameras must still find the claimed statics, so a claim is taken out per camera (a cull mask bit), not by
  removing the node.

## How old and new casters share a map (built as above)
A cascade is one layer of a depth32float array, cleared to 1, and keeps the nearest depth. Order does not matter, so
both paths draw into the same pass with the same matrix. The new draws go first, right after `Scene::beginPass` has set
the viewport, before the old path has bound anything: none of its caches go stale. Conditions:
- same matrix (`camera view * projection` after the crop, with GL's z remapped to 0..1), no culling of faces, the same
  polygon offset, no depth clamp;
- a caster is in exactly one path, and changes path in the same frame for the main view and all shadow views;
- the bridge opens a pass at its first draw. When the old path has no caster left, the new path opens (and clears) it;
- the pass can be smaller than the engine's texture (OT3-1822) or muted: use the size of the attachment.

## What I need from the lists
| from | what |
|---|---|
| world | group flags `CastsSun` and `CastsLamp` (people and furniture; no walls, floors, ceilings or lamp bodies). What entered, left or moved comes with `WorldChanges`; part shadow keeps each group's last bounds, so only the lamps it touches redraw |
| cull | a list per **view**, not per frame, by wanted and excluded group flags. In a shadow view no occlusion test, no smallest size, and no plane on the sun's side: a house behind the player casts too |
| cull | the shadow matrices exist after the CPU cull, before the first pass: the culling pass runs in between |
| material | two depth-only pipelines: solid without a fragment stage, and alpha-tested (texture array, layer, UV, alpha reference; the test of `shadowcasting.frag`). Half-transparent materials as `shadowsbin.cpp` treats them |
| light | `GpuLight::shadowSlot`. The weight 0..1 is in part shadow's block, by slot. A lamp's shadow takes away only that lamp's light, never the room's |
| lead | a place for that block: 2 sun matrices, 4 lamp matrices with weights, texel sizes, fade range. Bindings: two `texture_depth_2d_array` (sun, lamps) and one comparison sampler |

## Views per frame, at most
| tier | outdoors | indoors | map memory (computed) |
|---|---|---|---|
| low | 1 (people and ground only, as today) | 1, as today | 16 MB, as today |
| mid | 2 | 2 lamps | 32 MB as today + 16 MB |
| high | 2 | 4 lamps | 128 MB as today + 32 MB |

Lamp maps are 1024 x 1024, two layers per lamp (still and live). An indoor view draws only when something in that lamp's
reach moved.

**Who owns the maps, and when they are valid:** sun maps stay the scene's (`CascadeArrays`) as long as an old receiver
samples them; lamp maps belong to part shadow. All are drawn after culling and before the first pass that samples
them, and hold until the end of the frame. The still layer of a lamp lives across frames.

## What is kept between frames
- **Lamps: yes.** Lamp and furniture stand still. The still layer is drawn once, copied to the live layer, and moving
  things are drawn on top. WebGPU copies depth only as whole layers, so every lamp has layers of its own, no atlas.
- **Sun: no, not at first.** Computed from `weather.cpp` at timescale 30: the shadow of something 1000 units high moves
  4.8 units a second. To stay within a texel, a kept map would be redrawn after 0.2 (near) to 0.8 seconds (far), and
  whenever it shifts because the player walks or turns; copying it costs 32 MB (mid) or 128 MB (high) a frame. Redrawing from GPU lists costs the main
  thread next to nothing. Decide again with the bench's GPU times.

## Lamp shadows that hold still
- A map looks from the lamp's own place, straight down, about 150 degrees wide. Nothing about the player or the camera
  enters its matrix, so walking, turning and flicker cannot move a shadow.
- Lamps are picked by brightness and distance to the player, without flicker or view direction. A new one must be clearly
  better for a second; the old one fades out over about 0.6 s, then the new one fades in.
- Soft edges: about 9 compare reads, and only where a shadowed lamp reaches. Fade to nothing at the rim of the cone.
- **Is it worth it?** Counted from the three ESMs, 2790 people in interiors: 54% stand in the reach of a lamp above their
  head. For people any lamp reaches, the two best lamps overhead give about 36% of the light (median, rough falloff). The room's
  fixed light, all the old lamp shadows (OT3-1178) could take away, gives about 16%. Around the best lamp stand 8 pieces of
  furniture (median; 23 at the 90th percentile).

## Finer shapes (`Part::finer`): shadows follow the level in the picture
With the original as caster, a finer surface that lies inside it stands in its shadow: dark patches on lit rock. Today's
bias (1 unit along the normal, slope factor 1.1) lets a surface lie this far inside before that happens, computed in units:

| surface to sun | faces it | 45 degrees | 75 degrees |
|---|---|---|---|
| near map (texel 0.5 to 1) | 1.0 | 1.3 to 1.8 | 1.4 to 2.1 |
| far map (texel 4) | 1.0 | 3.2 to 4.1 | 4.0 to 5.3 |

2 units are too many, and more bias would lift every shadow off its foot. So a shadow view draws the level the frame chose
for the part. The original may cast only for a shape that never lies more than 0.5 units inside it; lying outside is harmless.

## Skin (step 3, with part people)
Wrapped light reaches past the edge where skin turns from the light; there the head stands in its own shade. The lookup
takes a distance `toLight` per pixel and per light, in units, and compares the point as if it stood that much nearer to the
light. It costs no texture read: for the sun only the depth changes, for a lamp the point slides along its ray to the lamp,
so its place in the map stays (not past the map's near plane). 0 is today's lookup.
- `toLight = 2 * R * min(max(0.1 - N.L, 0), wrap)`, R per body part, in the record of its shape. A ray from a point past the
  edge of a ball leaves it after `2 * R * -N.L`, so this is just enough. Part people measured R on the retail bodies
  (`people.md`, `ot3-fan-b7-people`): 8 for a head, 22 for a chest, so at wrap 0.3 at most 4.8 and 13 units. R too small brings the hard line back.
- Skin that faces the light gets 0, so a hood or a hat brim keeps its whole shadow there. Only in the wrapped band does
  something nearer than `toLight` lose its shadow.

## Open
- The refraction camera has maps of its own at `refraction scale = 1` (docs/WEBGPU.md, WG9): in step 2 it should read the
  main view's maps instead. To be checked against the picture.
- GPU time of every pass: unknown until the bench has a slot.
