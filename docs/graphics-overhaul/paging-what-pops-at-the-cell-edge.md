# What appears out of nothing when the next cells load (pass 327)

OT3-1065, notes only, 2026-12-22, code of `ot3-fan-hf15scen` at 21:30 UTC. **Counted from the three retail masters and archives,
and read in the code. Nothing here was seen in a picture, and no frame time was measured.** The far lamps and frozen banners are in
[`paging-lamps-banners-beyond-active-grid.md`](paging-lamps-banners-beyond-active-grid.md); people on low are in
[`actors-low-tier-pop-in.md`](actors-low-tier-pop-in.md); the freeze at a crossing is in [`cell-crossing-hitches.md`](cell-crossing-hitches.md).

## What we have now

- Nine cells round the player are live. The next row becomes live when the player is 1,024 units past a border
  (`mwworld/scene.cpp`, `getNewGridCenter`), so its near edge is then **7,168 units** away, about 100 m.
- Before that, object paging draws the row as merged far objects, without what is too small: an object is left out when its radius is
  below distance × `object paging min size` × a factor of 0.3 to 1. The factor is high for a mesh with many corners that stands alone
  (`mwrender/objectpaging.cpp`, `createChunk`). The page sets 0.02 on low, 0.01 on mid and 0.003 on high.
- What was left out appears all at once when its cell becomes live. On mid the fog starts at 9,216, so it does not hide it.

## Counted

Every outdoor cell entered from each of its four sides, 5,200 crossings. A pop is an object of 8 pixels or more on a screen 1,080 lines
high, made smaller by the fog in front of it.

| tier, min size | crossings with a pop | the worst tenth has at least | worst | far objects in the arriving row, mean | their vertices, mean |
|---|---|---|---|---|---|
| low, 0.02 | 564 (11%) | 1 | 11 | 5 | 1,500 |
| **mid, 0.01 (today)** | **3,209 (62%)** | **12** | **55** | 98 | 29,200 |
| mid, 0.0075 | 2,129 (41%) | 5 | 36 | 104 | 30,600 |
| **mid, 0.005** | **985 (19%)** | **1** | **16** | 108 | 31,400 |
| mid, 0.003 | 0 | 0 | 0 | 112 | 31,900 |
| high, 0.003 | 0 | 0 | 0 | 323 | 93,000 |

On mid the largest are up to 18 pixels: barnacles, shells, stoneflowers, mushrooms, heather, barrels, signposts. Balmora entered from the
south has 44.

**How sure.** The factor is estimated with one render state per model. Models that share states lower it, so the true numbers are
probably somewhat smaller in every row. A far chunk can also have been built when the player was farther away, which leaves out more. The
order between the rows does not depend on either.

**What no size setting reaches: lamps.** Paging does not draw lamps unless `?farlamps=1` (OT3-1406, built, off). 1,205 crossings on high
and 425 on mid have a lamp post or lantern of 4 pixels or more that appears with its cell, 4.0 and 2.5 of them on average.

## The improvement

**Mid at 0.005.** Draft `mid-far-objects.diff`: one value on the page, `?minsize=N` to compare, and the test that pins the value.

| | |
|---|---|
| effort | landed in minutes; one picture pair first |
| frame time | not measured. 10 objects and 2,200 vertices more in a row of three cells, on average; I expect most to be merged with what is drawn already (a guess) |
| memory, download | a little more geometry in the far chunks, not measured; no download |
| browser, multiplayer | the same path high already uses with a smaller value; pictures only, nothing the server sees |
| rebake, assets, licence | none |
| priority | **P2**, mid only |

0.003 would remove the rest for another 500 vertices. High uses it only together with sharper far ground, so 0.005 is the careful step.
**Low stays:** its view ends at 8,192, and the fog covers half and more of what arrives.

**The picture pair:** mid, `?minsize=0.01` against none, walking north from cell -3,-4 into -3,-3 (Balmora) and from 0,-9 into 0,-8.
**The lamps** are a look and wait for four pictures of s2009 (`farlamps`) and then the maintainer.
