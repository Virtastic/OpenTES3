# What appears out of nothing when the next cells load: a proposal (passes 327 and 328)

> **Rebuild (pass 328): nearly free, step 2.** Step 1 changes nothing here, because it draws the same merged far objects. See section 5.

OT3-1065, notes only, 2026-12-22. **Counted from the three retail masters and archives, and read in the code. Nothing here was seen in a picture, and no frame time was measured.** The far lamps and frozen
banners are in [`paging-lamps-banners-beyond-active-grid.md`](paging-lamps-banners-beyond-active-grid.md); people on low are in [`actors-low-tier-pop-in.md`](actors-low-tier-pop-in.md); the freeze at a crossing
is in [`cell-crossing-hitches.md`](cell-crossing-hitches.md).

## 1. In short

- On mid, **22% of the ways into a new cell** show at least one small thing appear at once: grass tufts, stoneflowers, mushrooms, signposts, barrels. **Pass 327 said 62%; that did not ask whether a hill or the sea is in the way.**
- One page value repairs it. Mid at 0.005 (built, OT3-2607, `0d2b8453e` on `ot3-fan-b6-farshape`): 5%. **Mid at 0.003, high's value: 0.4%**, for 7% more far draws and 4% more far vertices than 0.005.
- **Proposal: land 0.005 now, and go to 0.003 after one picture pair and one frame time.** No engine change, no rebake.
- A fade in today's renderer is not worth building. In the new engine it is nearly free.

## 2. Why it happens, and why on mid

- Nine cells round the player are live. The next row becomes live when the player is 1,024 units past a border (`mwworld/scene.cpp`, `getNewGridCenter`), so its near edge is then **7,168 units** away, about 100 m.
- Before that, object paging draws the row as merged far objects and leaves out what is too small: radius below distance × `object paging min size` × a factor of 0.3 to 1 (`mwrender/objectpaging.cpp`, `createChunk`).
  The page sets 0.02 on low, 0.01 on mid and 0.003 on high. What was left out appears all at once when its cell becomes live.
- **A far piece keeps what was chosen when it was built** (it is cached by place and size). On mid a one-cell piece is built when it first comes into view, up to 14,189 units away, and pieces at the corners of the arriving row are
  never built again before the crossing. So the choice is made for a much larger distance than the one it is seen from.
- **High does not have it because of the 0.003 alone.** Its sharper far ground (`lod factor` 1.25) was tried on mid in the count: 21%, no better.
- **On low** nothing is drawn as a far object at the moment of a crossing (counted: none), so no size setting can help. The fog there starts at 6,144 and hides most of it: 5% of the crossings.

## 3. Counted

Straight walks through every row and column of cells, both ways, in steps of 256 units; far pieces are kept as built, as the engine does. 3,254 crossings where the player stands on land. A pop is a thing of 8 pixels or more at 1,080 lines, made
smaller by the fog, in view, whose top can be seen over the ground.

| mid tier | crossings with a pop | with one of 12 px or more | worst | pops between crossings | far draws (all round) | far vertices (all round) |
|---|---|---|---|---|---|---|
| **0.01, today** | **21.7%** | 16.6% | 44 | 2,283 | 157 | 200,000 |
| 0.01, nearest use (B) | 13.6% | 7.8% | 34 | 231 | 175 | 215,000 |
| 0.0075, nearest use (B) | 7.4% | 2.5% | 16 | 172 | 191 | 230,000 |
| **0.005 (OT3-2607)** | **5.0%** | 0.9% | 14 | 471 | 196 | 234,000 |
| 0.005, nearest use (B) | 1.6% | 0 | 6 | 42 | 205 | 240,000 |
| **0.003 (proposed)** | **0.4%** | 0 | 5 | 46 | 210 | 243,000 |
| 0.01, `lod factor` 1.25 (C) | 21.0% | 16.0% | 50 | 472 | 171 | 200,000 |

Low today: 5.0%, worst 19. High today: **none** at the crossings, but 2,419 between them, about three in four cells walked: wooden lamp posts, stoneflowers and other plants of 8 to 15 pixels, most 12,500 to 16,000 units away, where a large far piece is replaced by smaller ones.

**Which things (mid today, 3,679 pops).** Two thirds are plants: `flora_bc_grass_01` 333, `flora_ash_grass_w_01` 186, `flora_ash_grass_b_01` 143, stoneflowers 216, grass of Solstheim 260; then lamp posts of wood (`furn_de_lightpost_01`, a static, 114),
ferns, mushrooms, heather, barrels and crates (117), shop and road signs (158). By type: statics 2,016, containers (plants to pick, barrels) 1,224, activators 250, doors 189.
**At what distance:** half of them between 7,700 and 9,600 units, nearly all under 11,000. Half are 12 pixels or less, one in ten 21 or more, the largest 32.
**Worst places on mid today:** into cell -1,-8 going north (44), -2,7 going south (42), -8,4 going west (40).

**How sure.** Houses and trees in the way are not counted, so the true shares are smaller in every row. The size factor is estimated with one render state per model; shared states lower it, which also makes the true numbers smaller. The first
run without hills and sea gave 65% and 28% where pass 327 had 62% and 19%. The order of the rows does not depend on any of this.

## 4. What it costs, today's renderer

All against mid today. Draws are counted all round the player; about a quarter of them are in view (a 91 degree wide picture). Memory is computed at 36 bytes a vertex and 6 a triangle.

| | far draws in view | main thread | memory | building a far piece | effort |
|---|---|---|---|---|---|
| **A1. mid 0.005** | +10 | 0.1 to 0.25 ms | +1.4 MB | +16% vertices | built: one value, `?minsize=N` |
| **A2. mid 0.003** | +13 | 0.1 to 0.3 ms | +1.8 MB | +20% vertices | one more digit on the same line |
| B. nearest use | +2 on top of 0.005 | under 0.05 ms | +0.2 MB | +2% | a day, engine rebake |
| C. `lod factor` 1.25 | +4 | under 0.1 ms, and more ground pieces | the ground's, not counted | smaller pieces, more of them | one value; **does not help** |
| D. a fade | both copies for half a second: up to a row of three cells twice | not counted | - | - | shader in every object variant, shader bake |

The main thread's time is computed: 8 µs a draw (quiet machine, 2026-12-01, `docs/WEBGPU.md` round 10) to 24 µs (loaded machine, this pass). Loading: the number of pieces built at a crossing does not change; each has more to merge, off
the main thread. **Not measured: frame time, the length of a crossing, memory.**

- **B, nearest use:** judge each thing's size as if seen from the nearest place this piece is still used from, `max(7,168, size × 8,192 × lod factor)`, instead of from where the player stands when it is built. One number in `createChunk`
  before the two size tests, and the same formula as `LodSimplify::nearest` (OT3-1128). It makes 0.005 as good as 0.003 costs, but needs a rebake, so **on mid A2 is simply better**. On high it would
  take the 2,419 pops between crossings down to 368, for 6% more far draws (989 to 1,047). What stays are plants to pick (kreshweed at 21,800), because pieces of two cells leave containers out. Not proposed: step 2 of the new engine does it better.
- **D, a fade:** a far piece is one merged mesh, so the leaving piece and the arriving cell must be drawn over each other with complementary dither. With A2 there is almost nothing left to fade. **Do not build it on the old path.**

### Steps

1. **For Christmas or right after:** OT3-2607 as it is (0.005), page only.
2. **After Christmas, one page change** (OT3-2632): mid 0.003. Files: `play/index.html` (`TIERS.mid.minSize`), `server/tools/far-shape.mjs` (`TIERS.mid`), `server/test/outdoorlooks.test.ts` (the pinned value). No rebake; `?minsize=0.005` compares.
3. **Picture pair:** mid, `?minsize=0.01` against `?minsize=0.003`, clear noon, walking north into cell -1,-8 and south into -2,7, one picture just before and one just after the crossing. Nothing small may appear in the second. Look also whether
   small things float or sink on the coarser far ground: that is the one new fault this could show.
4. **Frame time:** the same walk on an idle machine, p50 and the longest frame, both values. Take 0.003 if p50 is within 0.3 ms.
5. **Low stays.** High stays.

**Lamps are not reached by any size:** paging draws no lamps unless `?farlamps=1` (OT3-1406, built, off). Pass 327 counted, without hills, 1,205 crossings on high and 425 on mid where a lamp of 4 pixels or more appears with its cell. That waits for four pictures of s2009.

## 5. The new engine

- **Step 1 changes nothing.** It draws object paging's merged pieces, so it inherits the size setting. Do steps 1 to 4 above anyway.
- **Correction (pass 358):** the rebuild's lead does not promise the next line. `object paging min size` still decides what a far piece holds at all, and there is no plan to drop it. So mid at 0.003 stays useful: [`build-land-ahead-stays.md`](build-land-ahead-stays.md).
- **Step 2 (distant objects) ends the problem.** Things are kept apart and each is tested by its size on screen every frame (`docs/webgpu-engine/cull.md`: 3 of OSG's pixels, about 2.3 real ones). What appears is then 2 pixels high, wherever the player came from.
- **The cost there:** a part is 64 bytes, and a thing that shares its material adds no draw once textures sit in arrays. The far things of 0.003 are 836 copies on average, all round, against 662 today: some tens of kilobytes (computed).
- **A fade is then a line of shader:** the last part between 2 and 4 pixels is dithered in by its size; no second copy, no state. The group's spare numbers for a fade are reserved (`GpuGroupMatrices.normal[7]` and `[11]`). Use it for low too,
  where things still arrive with the fog.
- **To ask of parts world and cull:** a cell that becomes live must not change a thing's size test, or the pop comes back at another place.

## 6. The tool

`~/opentes3-work/gfx-diffs-combined/tools-pass328/pops.mjs` (with `scene-count.mjs`, from part world), outside the repo: `ci/capped.sh 2 -- node --max-old-space-size=1700 pops.mjs --v mid,mid.003 --top`. Reads the retail files in place; one tier takes 1 to 5 minutes.
