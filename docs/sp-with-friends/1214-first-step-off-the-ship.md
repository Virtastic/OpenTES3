# 1214: the first step off the prison ship stands still for 1 to 13 seconds

**Status:** waiting for files is mended in two steps for the release of 1 January 2027 (page: played, not enough; engine and page, 26 December: not played; last section);
the first picture and the load itself are timed, not mended, and not measured on January's engine. OT3-2405.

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

## Read again on 25 December, after the Christmas release (OT3-1089, OT3-2405)

**s905 has never run**: every sweep skipped it (it wants `MEASURE_ON=1`). It now prints the parts of the load itself, and the programs linked in WebGL behind the door.

What of OT3-1089's three open causes is left:

- **The docks and Fort Pelagiad were read with the game stopped although the ship had named them.** Findings 661 and 668 are live and fit both: a third of the cells were not named, and pieces that were dropped counted as named for good. Not seen in a run. s905 says it per read ("named").
- **The skeleton of Khajiit and Argonians:** named with a new player's menus since finding 662, live. Done as far as reading goes.
- **What is read inside the load itself, models and shapes on the processor:** not mended. `?preparse=1` (OT3-1679) does nothing here: it works through the cells the engine has been told to read ahead, on the ship that is only the one behind the door, and the page has the reading behind doors switched off (`preload doors = false`). So s905 has no pass for it (corrected 25 December). To try it, the engine would have to ask for the cell behind the door while that switch is on; whether it is worth it, the parts below say first.

**Compared with:** the table above. Longest frame 1,024 to 12,699 ms, files 128 to 7,730 (one 29,582), renderer 315 to 4,494, rest 744 to 3,201. The harness's line is even and its machine fast, so only the order of the parts carries over, not the seconds.

| s905 says | then |
|---|---|
| files over 500 ms | read this row first: they lie inside the other parts, mostly `nif` and `tex`. With "named" 0 the ship's list is still short; the worst reads are in the line |
| `nif`, `tex`, `phys` together are the largest part even without the files | read ahead behind the hatch, a few models a frame: the engine half that OT3-1679 lacks here |
| `scr` is the largest | the frames of a loading screen nobody sees: draw fewer of them during the load, and see what then moves into the first picture |
| `page` or `land` is the largest | the outdoor ground has to be begun on the ship; that is engine work of its own |
| the WebGL links are the largest, on WebGPU | the hidden context is quiet by then: the shader bake lacks these programs; find which |
| the same on WebGL2 | they are real there: ask for them on the ship |
| `unnamed` is over a third | name more parts before anybody mends anything |

## 25 December, evening: seen live again, and why the files were not there

A new player on engine 4909cc394447 stood still for **19.8 s** at the hatch and for 6.5 s right after. In the first stop 18.5 s were file reads:
`tx_masser_full.dds` 10.4 s, `tx_secunda_full.dds` 4.4 s, more pictures of the moons, about 1 s each. In the second 6.4 s: moon sugar, its model and
its picture, no thing of Seyda Neen's own (perhaps left there by somebody). In both stops files were over nine tenths.

A whole first visit was then played on a simulated line: the page's own start list and reader, the retail archives, everything on one line, the
hatch naming Seyda Neen as the engine does (`firstvisit2405.test.ts`). Two causes, both ours:

1. **What the start had downloaded was thrown away and downloaded again.** Since finding 1930 the start fetches just the bytes it reads, 21 MB. The
   page dropped them when the loading screen went, and the pieces around them are the last thing fetched ahead. The engine reads the sky at the
   start, lets its pictures go after a few seconds, for nothing shows them in a ship, and reads them again outdoors. The moons, the stars and the
   sun were already here once, and came over the line a second time with the game stopped.
2. **The menus of character creation took the room of the place behind the hatch.** What is needed first comes as exact bytes into 24 MB of memory
   (finding 2074). The 20 MB of every race's heads and bodies were asked for first and stayed; Seyda Neen may push nothing out, and got the rest.

Files still to be read over the line when the hatch opens (of 759 in the nine cells, of 76 in the sky):

| line, tier | on the ship | nine cells, before | sky, before | both, after |
|---|---|---|---|---|
| 5 Mbit/s, low | 45 s | 545 | 76 | 0 and 1 |
| 5 Mbit/s, low | 180 s | 404 | 42 | 0 |
| 10 Mbit/s, middle | 90 s | 403 | 42 | 0 |
| 25 Mbit/s, low | 45 s | 406 | 34 | 0 |
| 25 Mbit/s, middle | 90 s | 37 | 17 | 0 |
| 25 Mbit/s, high | 45 s | 21 (and 128 further off) | 41 | 0 (and 2 further off) |
| 50 Mbit/s, high | 45 s | 0 (and 73) | 19 | 0 (and 1) |

**The mend** (`play/streamfs.js`, `play/index.html`):

- The start's bytes stay until the piece around them is on the device, then they go. They count in the page's own memory limit, so no device holds
  more than before. `?startkeep=0`: as it was.
- The creation menus come in whole pieces only, behind the exact bytes of Seyda Neen.
- 36 MB of exact bytes on the middle tier instead of 24, inside its limit now, not on top: Seyda Neen with its surroundings needs 27.
- The model of the first rain is fetched ahead.

The start waits for the same 20.8 MB as before. **The price:** on 10 Mbit/s and less the race menu's bodies come later than some did, because the place
behind the hatch goes first: all of them two and a half minutes after the controls are given on 10 Mbit/s (45 s on the high tier before), four on 5
(as before). Who runs to the dock in 90 s on such a line can see a short stop at a click.

**Still open:** the first outdoor picture (1.5 to 4.5 s in the old table) and the load itself (1 to 3 s). January's stored pipeline list must be
recorded anew on the final engine, or the first picture builds its pipelines on the spot. What is left after that, s905 says; s2495 judges the files:

    MEASURE_ON=1 MEASURE_PASSES=area,startkeep=0 HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s905 ... ci/jenkins/run-harness.sh

## 26 December: played on the second January build, and it still stood still

s2495 (10 Mbit/s, 60 s on the ship): 11.3 s with a longest picture of 10.4 s, of it 7.2 s for files; beside a running test suite 18 s and 12.9 s. The
moons are gone from the list. s905 at 20 Mbit/s: 7.3 and 8.5 s with the files fetched ahead, 22.2 s without.

**One cause, ours:** past the nine cells around the player the ground view draws things from their still model (`r/siltstrider.nif`). The engine named
the moving one beside it (`r/xsiltstrider.nif`) for every cell. So the strider of Vivec, seen from the dock, and the banners and flags of Pelagiad were
read with the game stopped, the strider's pictures after it. Mended in `scene.cpp` (`nameModels`, `paged`), `areaprefetch.test.ts`, red before.
**Engine. Not played.**

**The other cause, ours too:** `o/flora_stoneflower_01.nif` and `f/furn_planter_01.nif`, about 1.6 s each, had been named 78 s before the hatch, and their
bytes were here. A moment earlier the game had read a banner and a flag out of the same 2 MB pieces, which nobody had named (the cause above). The game
goes on with such a file's own bytes while the rest of the piece follows (OT3-2209), and until the rest was in, `nearSync` took the piece for "on its
way" and asked nobody for what was here. It asks now, and the answer comes at once. Any place on a slow line could meet this. `play/streamfs.js`,
`door2074.test.ts`, red before (0.65 s for bytes that were here, now 0). **Page only. Not played.**

**Also seen:** with every file on the device the load still takes 5 s, 2.9 s of it for some 700 small reads from the device. Not mended.
