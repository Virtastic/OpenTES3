# The Arena Pit pictures: a patch on the far wall, and WebGPU a quarter brighter (pass 336)

OT3-1065, notes only, 2026-12-23. Pictures: s2003, build `fa9f1157`, Vivec, Arena Pit, one per renderer. They are two faults with two causes.
**How sure.** *Seen*: in the pictures or a log. *Measured*: on the pictures. *Counted*: from the retail files. *Read*: in the code. Neither mend has run in the game.

## 1. The patch on the far wall (OT3-2729)

**The pictures show more than a player gets in this room.** s2003 asks for a view distance of 3,600 units to bring the fade into the picture. The far wall is about 3,500 away. No tier goes below 4,096, and at a tier's full distance
(8,192, 12,288, 24,576) this room is clear to the end, as in the original.

**The cause is real, though (*read*).**

- A room's own fog ends at 7,168 units (OT3-1194), whatever the view distance. In thin fog, here 0.25, it only starts at 5,376.
- `fog.glsl` blends everything from 0.9 of the view distance on into the fog colour. That is a last resort for the far plane, and it is short: 360 units in the pictures.
- The view distance shrinks when frames are slow (`viewdistctl.lua`), indoors too: to 4,096 on low, 6,144 on mid, 12,288 on high. The slider in Options goes lower still.
- Below 7,964 (7,168 / 0.9) the blend starts before the fog has ended. The wall is then clear in front of the line and flat behind it.

**The original** ends a room's fog at the view distance and starts it at (1 - density) of that, so it never has a wall behind the fog's end. *From OpenMW's classic formula (`fogmanager.cpp`), not from the original running.*

**How many rooms (*counted*).** The straight line between the two placed things farthest apart; walls in between are not taken out, so these are upper bounds. 1,328 interiors, without the few that have a sky:

| the blend starts at | who | rooms longer than that |
|---|---|---|
| 3,686 | low at its lowest | 494 |
| 5,530 | mid at its lowest | 231 |
| 7,373 | low at its full distance | 98, but there the fog has ended before |
| 11,059 | mid at its full distance, high at its lowest | 20, the same |

The longest: the Forgotten Sewer under Mournhold 23,257, the Huntsman's Hall 16,567, Norenen-dur 14,808, Akulakhan's Chamber 12,475. Vivec's Underworks have about 9,400 each, Dagoth Ur's facilities 4,200 to 5,400, the Arena Pit 3,789.

**The mend.** `ot3-room-fog-ends-at-the-far-plane.diff` (engine C++): the room's fog ends where the blend begins, and follows the view distance as it glides. In the Pit at 3,600 the wall fades over 810 units
instead of 360. At a tier's full distance nothing changes. Cost: two multiplications a frame. On a slow machine the fog in long rooms stands nearer than before, as in the original with a short view distance.

**The other way, not chosen:** never let the view distance shrink indoors. It would look best, but it costs frames where they are missing. Between 4,096 and 8,192 units there is something to draw in 422 rooms, and in 96 of them it is more than a quarter of the room.

## 2. WebGPU is brighter because WebGL2 never gets our tone (OT3-2730)

**Neither gamma nor lamps.** *Measured:* the factor is the same everywhere, 1.24 to 1.29, also in the patch, which is pure fog. With the brightness lift undone, 0.42 stops lie between the pictures.

| | WebGL2 | WebGPU |
|---|---|---|
| average brightness (logarithmic) | 0.060 | 0.081 |
| what eye adaptation aims for | 0.080: **0.41 stops missing** | reached |

So WebGPU has adapted and WebGL2 has not started. Outdoors at noon it is the other way round: WebGPU is 0.19 stops darker, close to the 0.15 by which the filmic curve dims noon.

**The cause.** *Seen* in the log of a WebGL2 start (s2077, the same night): `scene target rgba8 (web float scene on, EXT_color_buffer_float no, renderer webgl2)` and `eye adaptation off, filmic off`, on a card that has the extension.
*Read:* `webscene.hpp` asks through `GLctx`, the context that is current. `osgViewer::Viewer::realize` lets go of the context when it is done, and the question comes after that. The answer is no on every machine.

**Who.** Everybody on WebGL2 on mid and high with a separate graphics card. They have had no filmic curve and no eye adaptation since those became the default, and their bloom works on a picture of 8 bits, where bright sky glares (row 35 of
[`DECISIONS-PENDING.md`](DECISIONS-PENDING.md) says bloom needs the float scene). WebGPU, low and integrated graphics are not touched.

**The mend.** `ot3-webgl2-float-scene.diff` (engine C++, one line of JavaScript in it): ask the page's contexts, current or not. The new test runs the question with no context current; it fails on the old code.

**Small, but not without risk.** It switches on, for WebGL2, a path that by this reading has never run there. Decided costs (row 31, estimates): 0.2 to 0.5 ms of graphics time and 8 MB at 1080p. **Recommendation:** take it only together with one WebGL2 run, else after the release.
WebGL2 is the fallback, and today's look there is not broken, only flatter.

## What should be measured

1. **WebGL2 with the draft:** the log line must say `rgba16f`, then s2003 again. The two pictures should be within a few percent of each other, which would also let its wall check pass for the right reason.
2. **WebGL2 at noon and at night** (s990, OT3-1110) with frame times, before and after.
3. **A slow machine's room:** the Arena Pit with `?vd=4096` and any of Vivec's Underworks with `?vd=4096`, before and after the fog draft, one renderer is enough.
4. **s2003's limit:** it compares the far wall of two renderers. Until OT3-2730 is in, it measures eye adaptation, not fog. `?adapt=0&filmic=0` on both sides would leave the fog alone.

Tools, in `~/opentes3-work/gfx-diffs-combined/tools-pass336/`: `longrooms.py` (rooms by length), `farthings.py` (what stands beyond a distance), `eyegoal.py` (exposure between two pictures).
