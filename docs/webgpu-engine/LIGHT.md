# Part light: many lamps a view, looked up by cell (OT3-2591, step 2)

For `?wgen=1`, off by default. **Never run in the engine, on no graphics card.** "Computed" means worked out from code or counted from the
game files.

## What it is
Today, and in step 1, a group (a paging chunk or one object) has one list of at most 32 lamps, and each of its pixels goes through all of
them. A half-cell chunk of a town is reached by up to 22 lamps, one of its pixels by one or none. The view is cut into 16 x 9 x 24 cells;
each cell names the lamps that may reach a point in it, and a pixel goes through those.

| switch | light |
|---|---|
| `?wgen=1` | step 1: lists, as today |
| `?wgen=1&wglamps=cell` | the same light as today, to the last bit |
| `?wgen=1&wglamps=all` | no choice of 32 any more: a group has every lamp that reaches it. **Another picture where lamps are cut today**, so for the maintainer to see, never a default |

## Why the light is the same
- Today's shader skips a lamp that is farther than its radius, and every lamp that is not is in the cell. What a cell leaves out adds nothing.
- Within a cell the lamps stand by light id, as in today's lists: the order of a sum changes its last bits.
- Who may light a group is still chosen by world, with today's rule and held ids. Its record (`GpuGroupLights`, same 68 bytes) becomes a
  mask of 512 places, and a pixel passes over the lamps of its cell that the group does not have. That covers groups with more than 32
  candidates, the light a group ignores, and distant chunks, which have no lamps today.
- A group with 4 lamps or fewer keeps its list (`kFewLamps`): the cell costs a pixel about as much as looking at two or three lamps.
- A light that darkens softly (OT3-1249, `?softdark=1`) takes a share of the room's light within its radius and nothing beyond it, so it is
  in the cells like a lamp. It never has a shadow.
- If the cells do not fit (65,536 entries), or the view is no perspective, the view is one cell with all lamps: slower, the same light.

## How it is made
- On the CPU, once a frame and view (`LampCells`): per lamp, slice and row one square root, then runs of cells. A compute pass was the
  first idea; the CPU way is exact, a host can test it, and it needs no pass and no storage buffer that a shader writes.
- One buffer of 204 KB, made once, so no recorded bundle is ever voided. Written each frame: 14 KB and 2 bytes an entry.
- Bind group 0, binding 5, read-only storage, fragment stage: the fourth storage buffer there, of 8.
- The cell is found from the place in view space (`passViewPos`), not from the pixel: no value more between the stages, and it does not
  depend on size, render scale or which way up the picture is.
- The shader copies are rewritten as they are loaded (`lampCellsWgsl`): the loop's `count` becomes "go to the next lamp". Everything else in the
  copy stays, and a copy that does not have that loop is refused: its groups stay on the old path. The file of copies does not change.
- For shaders written by hand: `gen_lampsBegin(place in view space)`, then `while (gen_nextLamp() > 0i) { ... gen_lights[gen_lamp] ... }`.

## Cost
| | step 1 (lists) | by cell |
|---|---|---|
| lamps offered to a point: Balmora | 8.7 (most 22) | 0.86 (most 6) |
| Seyda Neen | 6.7 (most 13) | 1.13 (most 7) |
| Vivec | 6.0 (most 14) | 1.15 (most 6) |
| Ald-ruhn | 1.5 (most 8) | 0.32 (most 8) |
| Balmora, Guild of Mages | 2.0 (most 8) | 1.97 (most 8) |
| Balmora, Guild of Fighters | 2.1 (most 8) | 1.50 (most 6) |
| Seyda Neen, Arrille's Tradehouse | 2.3 (most 11) | 2.01 (most 6) |
| Vivec, Foreign Quarter Canalworks | 1.7 (most 8) | 1.91 (most 7) |
| main thread | groups choose again only when a lamp near them changed: next to nothing | the same, and the cells: 6 to 42 us a view (median by place, most 63), on the laptop's processor and not as wasm. `=all` drops the choice |
| written a frame | 80 bytes a lamp | the same and 14 KB + 2 bytes an entry |
| graphics memory | - | 0.2 MB |

(Counted on 2026-12-24 from the retail cells with `gen/tools/lamp-count.mjs` and the code that is here: points on the placed things, 16 to 48
views a place. "By cell" is without the short lists: a group of 4 lamps or fewer keeps its list. The buffer holds 13 to 22 KB of numbers in use.)

- **What it gives is time of the graphics chip, not of the main thread.** Step 1 already took the main thread's part away: today every drawable in
  view chooses its lamps again in every frame, step 1's groups do not.
- **It pays in towns, not in rooms.** Outdoors a point is offered 5 to 10 times fewer lamps. In a room an object is small, its list is as short
  as the cell's, and 9 of 10 keep the list; there only the cells' cost remains. So this is **not** the cure for the guild hall of OT3-1229
  (35 ms on an M1 at 4 megapixels), as this page said before the count. In a run, `=cell` indoors must not be slower; if it is, it goes
  off in rooms.
- In none of the 8 places does a list lose a lamp today, so `=all` shows nothing new there.
- `CellGrid{ 12, 8, 16 }` halves the fixed part and the time, and offers a point up to a third more lamps: for low graphics, if a
  measurement asks for it.

## What a run must show
1. `?wgen=1` against `&wglamps=cell`, same instant, no pixel different: Balmora and Vivec at night, Guild of Mages, a cave; and Tel Aruhn with `&softdark=1` (OT3-1249).
2. `gpuMs` of both, on low and on integrated graphics; `insideMs` of `__omwWgen` for the main thread.
3. `__omwWgen.lamps`: `reach`, `entries`, and `whole` is false. The log says neither "a shader copy cannot be used" nor "the lamps do not fit the cells".
4. `=all`: pictures for the maintainer of a town at night from afar, where today lamps are cut. The old path still cuts at 32, so ground,
   people and leaves beside a wall may be lit by fewer lamps than the wall.

# Lamp shadows that hold still (OT3-2576)

The design is SHADOW.md's (part shadow). `?wgen=1&wglampshadow=2` (meant for mid) or `=4` (high); off by default, nothing
for low, in rooms only. **Never run,
on no graphics card.** `gen_lampshadow.hpp` has the choosing, the redrawing and the shader; `gen_lampshadow_gpu.*` the maps, drawn by the
same code as the sun's (`gen_depth_gpu.*`).

- **The map** looks straight down from the lamp, 150 degrees wide, 1024 x 1024. Nothing of the player or the camera is in it. A shader turns
  the way from lamp to point into the world's axes, so one small block (112 bytes a frame) serves all lamps.
- **Which lamps:** brightest at the player's place, each at the brightest it was ever seen, so flicker chooses nobody. Another one has to be a
  quarter better for a whole second; then the old shadow fades for 0.6 s, and only then the new one comes. A lamp that moved within
  half a second has none, so a carried torch never has one.
- **What casts:** groups with `Group_CastsLamp` that are solid. Not the lamp's own body (its box holds the light), nothing that hangs above it.
- **Drawn again** only when a caster in the lamp's reach came, went or moved, or a shape that was missing has reached the card.
- **What it takes away:** that lamp's own light, through `clusterFade()`, which today's shader multiplies with nothing else. The light of the
  room stays. Nine reads a pixel, only within a shadowed lamp's reach; it fades out at the rim of the cone.

## What is missing, and it matters
- **People cast none.** They are not in the new path yet (part people), and neither are leaves and other shapes with holes. So today this is the
  shadow of furniture. The fixed shadow of OT3-1178 stays for people.
- **People and other things of the old path do not receive it either:** a table's shadow lies on the floor, not on the man who stands in it.
- One layer a lamp, not two. The second (still things apart from moving ones) saves nothing before people cast: around a lamp stand 8
  pieces of furniture (median, 23 at the 90th percentile), and in most frames nothing moves.
- A thing that the old path never drew, because it has always been behind the player, is not on the card and casts nothing until it is seen.

## Cost (computed)
| | mid | high |
|---|---|---|
| graphics memory | 8 MB | 16 MB |
| a frame in which nothing moves | 112 bytes written, no pass | the same |
| a map drawn again | one pass, about 8 to 23 pieces of furniture | the same |
| a pixel | 9 comparing reads for each shadowed lamp that reaches it | the same |

## What a run must show
1. Off: the picture and the shaders of before. On: `__omwWgen.lampShadows.maps` stands still while the player walks and turns in a room where nothing moves.
2. Pictures of a guild hall and a tavern with and without: no stripes on floors and table tops, no gap under a table's legs, no shadow of the
   lamp's own body, no jump when lamps change.
3. `gpuMs` of both on mid and high.
4. Whether it is worth having before people cast is for the maintainer to say, from the pictures.
