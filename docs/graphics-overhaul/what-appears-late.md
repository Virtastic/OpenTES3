# What appears late (pass 351)

OT3-1065, notes only, 2026-12-23. Sister of [`what-moves.md`](what-moves.md). Read at the tip `1c89e0cae`. **Nobody has filmed any of it.** "Counted" and "computed" come from the retail files or the engine's formulas, "read" from the code alone.
"Original" is Morrowind as shipped, as far as OpenMW's code and our notes describe it; it was not run here. 70 units are about 1 m. Pixels are for 1,080 lines.

**In short.** On the first visit with WebGPU, every new *kind* of thing is missing until its shader is ready. The mend is built, but its list is still empty. On mid, small things, hills and sharp ground arrive in front of a walker; three page values end most of that. Two small new ones: lamps that light up at once, and friends who appear without a fade. Low needs only the first mend, and that one costs no frame time.

## 1. Ranked

| # | what comes late | where, or how long after | tier | original | cheapest mend | cost | state |
|---|---|---|---|---|---|---|---|
| 1 | **A new kind of thing is missing, then there** (a wall, a creature, a spell's glow) | from first sight until its shader is made. How long is **not measured** | all, WebGPU, first visit after a release | no | ship the recorded list: run s2096, commit `play/gpu-pipelines.txt` | 0 a frame; the loading screen waits 3 s at most | built (finding 830). **The file holds no entry yet** |
| 2 | **Small things** at a cell border: grass tufts, signposts, barrels | 7,168 units and more; 21.7% of the ways into a cell (counted) | mid; low 5.0%, high none at borders | its land ends there, in fog | `minSize` 0.005, then 0.003 | main thread 0.1 to 0.3 ms, 1.4 to 1.8 MB (computed) | OT3-2607, side branch; OT3-2632 |
| 3 | **Hills take their true shape** | mid 8,192, high 10,240; 4 px or more in 32% and 36% of the cells walked (computed) | mid, high | has no far land | `?farhills=1` | no draws; far triangles times four; frame time not measured | merged, off (OT3-1128) |
| 4 | **People** | fade in from 3,072 to 2,765 units (44 to 40 m) | low; mid and high 7,168 to 6,451 | farther off | none cheap: 20 to 25 draws a person | low must not pay | waits for step 3 of the new engine |
| 5 | **Soft ground turns sharp** | 8,192 units; the far picture is magnified 1.8 times there. High starts at 10,240 with twice the points and stays sharp | mid | has no far land | `?complevel=1`: near ground's method all the way | +12 to 24 draws, GPU 0.1 to 0.3 ms (estimated); **saves** about 17 MB | page value exists; no pictures |
| 6 | **Lamp posts and lanterns** come with their cell | 7,168 units and more; 4 px or more at 1,205 borders on high, 425 on mid (counted, hills left out) | mid, high | draws nothing that far | `?farlamps=1` | a few draws a town (guess) | merged, off (OT3-1406) |
| 7 | **A lamp's light is there at once** (new, section 2) | up to 8,192 units, at up to 79% strength; 2.0% of the ways into a cell (counted) | all, at night | lights come with their cell too | `maximum light distance` 7168 | 0 | page value exists (`?lightdist=`), needs s64 first (OT3-3298) |
| 8 | **A friend is there at once** (new, section 3) | 8,192 to about 11,000 units, 15 to 11 px | mid, high | no friends | fade the new body in over half a second | 0 | small engine change (OT3-3299) |
| 9 | **Relief on walls and rocks** | on the second visit to a place | mid, high | no relief | keep the maps on the player's disk | 0 a frame | OT3-2513, 2514, written, after Christmas |
| 10 | **Banners, striders and smoke start to move** as their cell arrives | 7,168 units and more | mid, high; low in fog | draws nothing that far | none cheap | - | new engine, step 3 |
| 11 | **Far land comes and goes** | one step (1,024 units, high 2,048) at a time, the fog glides 1.5 s | slow machines | fixed distance | done: the street's distance is kept behind a door | 0 | merged (OT3-3220), not seen |
| 12 | **A friend's clothes** | one frame after the body; if files are missing the whole body waits, 6 s at most | all | no friends | none: rare, and the mend touches every body | - | finding 927 merged |

## 2. Lamps that light up at once (row 7)

- **Read:** a lamp's light fades with distance, from 6,963 to 8,192 units (`LightManager::getLightsInViewSpace`; `maximum light distance` 8192, `light fade start` 0.85). But a lamp exists only once its cell is loaded, and a new row of cells begins at 7,168 units. So a lamp in its first 1,024 units starts part-way up instead of at nothing.
- **Counted:** 12,686 ways into a cell on land, four lines each, hills taken into account, houses and fog not. At 255 (2.0%) at least one lamp ahead starts at more than a tenth of its strength, at 1.3% at more than three tenths. Nearest 7,218 units, strongest 0.79. Most at once: 6, into cell 3,11 going north and 3,-10 (Vivec) going south.
- **Mend:** 7,168 instead of 8,192. The fade then runs from 6,093 to 7,168, and the count is 0. Lamps in that band get a little dimmer than today.
- **Careful:** in August the value 4096 broke real key presses in s64, three times out of three, and nobody found out why (comment in `play/index.html`). So s64 first, with the new value.
- The posts themselves are row 6.

## 3. Friends who are there at once (row 8)

- **Read:** another player is drawn as far as the land (finding 1512) and fades over its last tenth: 7,373 to 8,192 units on low, 11,059 to 12,288 on mid, 22,118 to 24,576 on high. But the body is made only when the friend's cell touches ours (`poseInView`, `global.lua`), so 8,192 units away at the least, and the server sends nobody beyond 12,288.
- **So** low is right: the fade covers it. On mid a friend between 8,192 and 11,059 units appears whole, on high anybody up to 12,288. That is 15 px high at the near end, 10 at the far end (computed for 128 units).
- **Mend:** a new body starts unseen and fades in over half a second, in `Actors::updateVisibility`, for other players only. It is see-through for that time, so it is drawn in the slower way for half a second. Not for a rebuilt body (new clothes), or it would blink.

## 4. Looked at and found calm

- **Shadows' far edge:** fades with the distance from the eye, nothing jumps: low 307 to 512 units (4.4 to 7.3 m, people only), mid 1,382 to 3,072, high 1,843 to 4,096. The sharp and the soft map are blended over a band. Reaching farther costs shadow draws, and low must not pay.
- **Textures from small to large: does not happen.** A texture is read whole, with all its sizes, before the thing is placed. On a slow line the game stands still instead (findings 660, 661, 2074). A file cut off by a lost connection shows a warning colour until it can be read again (finding 1350).
- **Water and sky after a door:** right in the first picture. The pictures behind the water are made in the same frame. Weather and wet ground are set at arrival (OT3-2850). The eye adapts for 2 to 3 s going in, with a separate card only.
- **The black after a door or a journey** waits up to 1 s until nothing is left out (finding 829, WebGPU). It does not cover a border crossed on foot.
- **Lamps past the limit** of 32 on one thing: only three pieces of land in Balmora, far off. Moonlight and the sun change places while dimmed to nothing.
- **Loose things** on the ground come with their cell too, but anything under 23 units across is less than 3 px high at 7,168 units and is not drawn there anyway (computed).
- **Grass** is off. **Riding:** there is none; a silt strider is a black screen. Running or flying fast meets the same things, only more often.

## 5. The first ten seconds after the loading screen

In [`first-ten-seconds.md`](first-ten-seconds.md). Of this list only row 1 (first visit) and row 11 belong there. People stand right in nine rooms of ten in under 0.1 s.

## 6. What to do, in order

1. **Before the release, if there is a gap:** s2096 on the build that ships, then commit its list. It is made for one shader set, so an older build's list may not fit. Without it every player's first evening has row 1.
2. **After Christmas, page only, mid:** `minSize` 0.005 (row 2), `?complevel=1` (row 5), `?farhills=1` (row 3). One walk can judge all three. Rows 3 and 5 meet the player at the same distance, so take their pictures together.
3. **All tiers:** the lamp line (row 7), after s64.
4. **With the next engine bake:** the friend's fade (row 8).
5. Not on today's renderer: a fade for far things (row 2), more people on low (row 4).

## 7. Which run gives the missing numbers

| for | scenario | what to read |
|---|---|---|
| row 1 | s2093, plain and with `S2093_LIST=1` (after s2096) | frames that left something out, on a run through Balmora |
| row 1 behind a door | s2094 | how long the picture had holes; it fails over 1.2 s |
| rows 1, 11, 12 | s2198 | the film's `entry` and `shop-in` strips, a picture every 200 ms |
| row 3 | s2009, `OUTDOOR_LOOKS=farhills OUTDOOR_TIERS=mid,high`, booked for 25 December | the pairs and the frame time |
| rows 2 and 5 | **none yet.** Mid, running north into cell -1,-8, a picture every 200 ms for 10 s, today against the new values | what appears between two pictures |
| row 7 | s64 with `maximum light distance` 7168, then the same walk by night into cell 3,-10 going south | s64 passes; no lamp starts at once |
| how long a border takes | the `[cell] load to=` lines of any run (s1612) | ms by part |

Count for section 2: `~/opentes3-work/tmp-p348/move/lampcross.mjs`. Rows 2, 3 and 6: [`paging-what-pops-at-the-cell-edge.md`](paging-what-pops-at-the-cell-edge.md), [`distant-land-and-horizon.md`](distant-land-and-horizon.md). Row 5: [`terrain-composite-map-lod-border.md`](terrain-composite-map-lod-border.md).
