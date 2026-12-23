# Distant land and the horizon, by tier (pass 341)

OT3-1065, notes only, 2026-12-23. **Computed from the retail files or read in the code; nobody has filmed any of it.** Small things and plants that appear at the cell edge: [`paging-what-pops-at-the-cell-edge.md`](paging-what-pops-at-the-cell-edge.md).

**In short:** on mid and high the hills themselves change shape in front of a walker, by 4 pixels or more in every third cell. A switch for it is on `ot3-fan-hf15scen`, off (`?farhills=1`). In ash and blight one sees a third to a half as far as by the original's rule.

## 1. Where things begin and end (units; 70 are about 1 m)

| | low | mid | high |
|---|---|---|---|
| land, water, large buildings, trees | 8,192 | 12,288 | 24,576 |
| fog in clear weather starts | 6,144 | 9,216 | 18,432 |
| the last tenth melts into the sky | from 7,373 | from 11,059 | from 22,118 |
| haze before the fog | none | yes | yes |
| ground with every point | all of it, except a sliver at the sides | to 8,192 | to 10,240 |
| people | 3,072 | 7,168 | 7,168 |
| sun shadows | 512 | 3,072 | 4,096 |
| lamps, with their light | the player's cell and the eight round it, so 7,168 at least; their light fades to nothing at 8,192 | same | same |

A slow machine draws less: the view distance halves itself at most (floor 4,096).

- **Fog against sky:** no hard line by the code: the far land is mixed into the picture of the sky itself. In the pictures of 1152f3dc (Seyda Neen, by day and in a pink sky) no line is seen.
- **Seams between cells:** neighbours of different fineness are stitched along their edge (`terrain/buffercache.cpp`). None seen in those pictures.
- **Things on the coarse ground:** 43,713 buildings, rocks and trees checked. 0.5% stand 4 pixels or more in the air on mid, 0.2% on high (1.6% and 0.8% out where the points are 512 apart). Not worth a mend; `?farhills=1` removes most of it.
- **A silt strider** is no ride through the land: the picture goes black, time passes, and the player stands at the goal (`travelwindow.cpp`). Nothing pops on the way.

## 2. The hills jump (OT3-1128)

A far cell is drawn from every second point of its land (`vertex lod mod = -1`), and a block of two cells from every fourth. When the player comes within 8,192 units (mid) or 10,240 (high) the finer piece takes its place in one frame.

Straight walks through every row and column of cells, both ways, steps of 256 units, 3,966 cells walked on land, 1,080 lines. Hills in the way and clear-weather fog are taken off; trees, houses and haze are not, so the true shares are smaller.

| | cells with a jump of 4 px or more | 8 or more | 12 or more | most | triangles, pieces of a cell and more, all round |
|---|---|---|---|---|---|
| mid today | 31.5% | 9.1% | 2.6% | 32 | 21,000 |
| mid, `?farhills=1` | 0 | 0 | 0 | - | 83,000 |
| high today | 36.4% | 10.8% | 2.3% | 34 | 70,000 |
| high, `?farhills=1` | 0.2% | 0 | 0 | 5 | 282,000 |
| low, either | 0 | 0 | 0 | - | 2,000 / 9,000 |

- **Worst places:** the hill in cell 4,10 on Red Mountain walking south (32 on mid), Holamayan (cell 19,-4) walking north (34 on high), cell 0,5 walking north (22 on mid).
- **Cost:** no more draws. **Frame time, memory and building time are not measured**; OT3-955 saw the same frame time with it in still pictures on high.
- **Decide with:** s2009, `OUTDOOR_LOOKS=farhills OUTDOOR_TIERS=mid,high`, about 26 minutes, booked for 25 December, 13:30 UTC. Take mid first if the frame time is within 0.3 ms.
- **The new engine:** keep every point out to the first two-cell pieces, or move the points over half a second in the vertex shader.

## 3. How far one sees, against the original

Distance at which half / 90% of the land is hidden. "Original" is OpenMW's classic rule with the original's numbers at its longest view, 7,168.

| weather | original | low | mid | high |
|---|---|---|---|---|
| Clear | 4696 / 6680 | 7168 / 7680 | 10232 / 11424 | 19112 / 22632 |
| Cloudy | 4592 / 6656 | 7168 / 7680 | 10160 / 11416 | 17200 / 20992 |
| Foggy | 3584 / 6456 | 2832 / 3320 | 2464 / 3216 | 2464 / 3216 |
| Overcast | 4664 / 6672 | 7176 / 7680 | 9952 / 11384 | 13376 / 16328 |
| Rain | 4304 / 6600 | 7056 / 7664 | 8344 / 10432 | 8344 / 10432 |
| Thunder | 3584 / 6456 | 6912 / 7640 | 7168 / 9208 | 7168 / 9208 |
| Ashstorm | 3232 / 6384 | 1848 / 2336 | 1496 / 2216 | 1496 / 2216 |
| Blight | 3232 / 6384 | 1352 / 1848 | 1056 / 1728 | 1056 / 1728 |
| Snow | 3584 / 6456 | 5840 / 7072 | 4864 / 6760 | 4864 / 6760 |
| Blizzard | 0 / 5168 | 696 / 1088 | 512 / 1000 | 512 / 1000 |

- **Clear to thunder: farther than the original on every tier.** On low the fog comes as a wall instead of slowly (OT3-2742, `?lowfog=1`, off).
- **Ash, blight and fog: nearer, on every tier.** Half the land is gone at 1,056 to 1,848 units in ash and blight; by the original's rule at 3,232. Blizzard differs too: ours is all white by about 1,000, the original's hides much at once and the rest slowly. The cause is one fog reference for all weathers (24,576, OT3-958), chosen by eye in fog at Seyda Neen.
- With the dust half as thick (OT3-2838), a storm here is **thick fog with little dust; by the original's rule it is thin fog with much dust.** That fits the picture of the ash storm, "brown fog with a few flakes".
- **A look decision, not made here.** To see it without code: the ash storm of s2009 with `?fogend=40960` (OpenMW's own reference, 1.7 times as far) beside today's, together with the `?eyefade=0` pair of OT3-2838.

## 4. Tools

`~/opentes3-work/gfx-diffs-combined/tools-pass341/`: `landwalk.mjs` (section 2), `landswap.mjs`, `floats.mjs`, `fogtable.mjs` (section 3).
