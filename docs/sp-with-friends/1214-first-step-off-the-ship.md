# 1214: the first step off the prison ship stands still for 1 to 13 seconds

**Status:** two of three parts have a fix on the branch from other findings (unbaked); the third is now timed, not fixed. OT3-2405.

- **Where:** the ship's hatch to Seyda Neen (cell -2,-9): `Scene::changeCellGrid`, then the first picture outdoors.
- **What a player sees:** the picture stands still, for some long enough that the browser offers to close the page.
- **Who:** every new player, once. **Severity:** high.

## Where the seconds go (live, 2026-12-10 to 12-22, the 15 sessions that left the ship in character creation)

Milliseconds of the longest frame. "Files" is the wait for streamed reads in that five-second window, "renderer" the longest
WebGPU frame near it, "rest" what is left. The three come from different counters whose windows do not match exactly, so the
rest is an estimate.

| day | tier | renderer | longest frame | files | renderer | rest |
|---|---|---|---|---|---|---|
| 12-10 | low | WebGPU | 12,699 | 5,004 | 4,494 | 3,201 |
| 12-13 | high | WebGPU | 8,173 | 4,608 | 2,029 | 1,536 |
| 12-13, second visit 4 minutes later | high | WebGPU | 1,211 | 152 | 315 | 744 |
| 12-13 | high | WebGPU | 11,183 | 7,730 | 1,933 | 1,520 |
| 12-13 | high | WebGPU | 4,713 | 1,904 | 1,461 | 1,348 |
| 12-13 | high | WebGPU | 10,517 | 3,666 | 4,083 | 2,768 |
| 12-18 | low | WebGPU | 7,405 | 1,143 | 4,079 | 2,183 |
| 12-18 | high | WebGPU | 6,267 | 1,748 | 2,694 | 1,825 |
| 12-20 | high | WebGPU | 35,083 | over 29,582 | 2,891 | about 2,600 |
| 12-22 | high | WebGPU | 9,376 | 3,930 | 3,080 | 2,366 |
| 12-10 | high | WebGL2 | 13,490 | 11,656 | not measured | 1,834 with it |
| 12-10 | high | WebGL2 | 1,152 | 128 | not measured | 1,024 with it |
| 12-10 | low | WebGL2 | 2,199 | 489 | not measured | 1,710 with it |
| 12-11 | high | WebGL2 | 1,050 | 255 | not measured | 795 with it |
| 12-13 | high | WebGL2 | 4,516 | 1,898 | not measured | 2,618 with it |

- **Files:** the largest part in most sessions. Findings 661 (20 of 32 cells off the ship were named) and 668 are on the branch.
- **Renderer:** in the 12-18 low session the draws of that window took about 64 ms, the submits 1 ms and the pipelines under
  20 ms, so nearly all of the 4.1 s is something else inside the draw. The wait for the hidden WebGL shaders (finding 826,
  on the branch) fits, and so does the warm second visit. That is inferred, not measured.
- **Rest:** the load itself, on the processor. The live engine does not split it.

## What happens between the hatch and the first picture

All of it is on the main thread and in one call. "Before" says whether it could be done while the player is on the ship.

| step | code | before the door? |
|---|---|---|
| the ship's cell goes | `unloadCell` | no |
| the files of the area are named to the page, urgently | `prefetchGridArea` | already, beside the hatch (OT3-762) |
| the ground and its far levels, for the whole view | `preloadTerrain` | in part: the terrain is switched to the outdoors only at the door |
| the far and near statics merged into chunks | `ObjectPaging::createChunk` | the models in it yes, the chunks no (as above) |
| nine cells: the ground's collision | `loadCell` | the land records yes |
| nine cells: models read and prepared | `SceneManager::getTemplate` | yes, one at a time |
| nine cells: collision shapes | `BulletShapeManager` | yes, one at a time |
| nine cells: things and people put into the scene, their Lua and scripts | `insertCell` | no |
| paths for walkers | navigator | not built in the browser online (finding 1040) |
| frames of the engine's own loading screen | `LoadingScreen::draw` | never shown (finding 923), but they also compile what was just loaded |
| the first picture: shaders, pipelines, uploads | the draw | pipelines are (OT3-1792); shaders: 826 |
| the server's state of the cell | `objects.lua`, later frames | no; timed already (`crossState=`) |

## What this ticket adds

The `[telemetry]` line of a window with a cell change names the parts that had no name, each only when it took time:
`crossLand=` (ground), `crossPage=` (statics merged), `crossObj=` and `crossAct=` (things, people), `crossOut=` (the place left),
`crossScr=` (loading-screen frames). Together with `crossNif=`, `crossTex=` and `crossPhys=` nothing is counted twice. File waits
(`crossSfs=`) lie inside the others. What `crossMs=` has beyond their sum is still unnamed. On WebGPU, `glLinks= glLinkMs= glLinkMaxMs=`
count the programs linked in the hidden WebGL context: after finding 826 they should be all but gone. No cost outside a load.

## Not done, and why

- **Preparing models on the ship, a few milliseconds at a time (OT3-1679).** Possible, but nobody knows what it would save: no cold
  outdoor load has been measured by part. In the only cold loads that were (Addamasartus, a cave: 575 and 647 ms) models were 38 %,
  and about half had no name.
- **Leaving out the loading-screen frames.** They are never shown, but they start the shader compiles during the load. Without
  them those start at the first picture. Which is faster has to be measured.

## Proof

`crosstelemetry.test.ts` (the header is compiled and run: parts nested in each other are not counted twice) and `glperf.test.ts`,
each failing first. **Engine rebake with the page.** Unrun: **s905** measures exactly this step (`MEASURE_ON=1`), s590 and s1290 pass the
same door. s1719 does not: it joins and never takes the hatch.
