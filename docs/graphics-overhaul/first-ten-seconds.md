# The first ten seconds after a door and after a journey (pass 348)

OT3-1065, notes only, 2026-12-23. Read at `cb94e0fae`. **Nobody has filmed it**: s2198 does, in the night to 24 December. "Computed" below means the engine's own code or files, run outside the game.
It starts where two others end: [`first-thirty-seconds-and-doors.md`](first-thirty-seconds-and-doors.md) (what is wrong for a moment), and finding 2074 (the files of a house one enters for the first time).

**In short.** Within one screen, little pops any more: the black waits until the picture is whole, the weather is right at once, fires already burn. What is left to a player's eye is, in this order:

| # | what one sees | who | mend | cost | ticket |
|---|---|---|---|---|---|
| 1 | **After a click on the strider, boat or guide the picture stands still with the travel list on it.** No loading screen, no black | everybody, every trip | raise the page's screen, travel two frames later | 0 a frame; the trip 33 ms longer | OT3-3175, written, engine; Recall, Intervention and Follow are still without |
| 2 | **The picture stands still at the door of a new house** | first visit | finding 2074: the house's own bytes first | 0 | in work, page |
| 3 | **High keeps its full view although it is slow** | high with a slow processor | a larger step | 0, frames get faster | OT3-3177, merged `87e143453` |
| 4 | **The land draws in after every shop:** for 5 to 14 s behind the door the fog comes closer, step by step | slow machines, mid and low most | remember the street's distance | 0 | mended for the final build (OT3-3220, client Lua), section 3; not seen yet |
| 5 | **The same wall is flat on the first visit and has relief on the second** | mid and high with a separate card | maps kept between visits, made on a thread of their own | 0 a frame | OT3-2513, 2514, written, after Christmas |
| 6 | **Going in from the sun it is a little too dark** for 2 to 3 s | the same | begin half way | 0 | a choice, section 5 |
| 7 | People breathe in step | everybody | a start of its own for each | 0 | idea, section 6 |

Rows 1 and 3 are new. Row 3 comes with the release (24,576 units); row 1 is as old as the web version.

## 1. What covers the picture today

| | a door | strider, boat, guide, Recall, Intervention, Follow |
|---|---|---|
| the page's loading screen | up at the click, transparent; the browser fades it in while the page is frozen. Gone 0.6 s after the picture moves, with a fade of 0.6 s | **none** |
| the game's black | hidden below it. Waits up to 1 s until nothing is left out of the picture, then clears in 0.5 s (finding 829, WebGPU) | the same, but only **after** the load; during it nothing the engine draws reaches the screen |

**Why:** a load is one piece of work for the page. The browser shows nothing new until it is over, so whatever shall be seen during it must be up before. Only a teleport door says so (`signalCellLoad` in `global.lua`; its comment: "teleport doors only"). `TravelWindow::onTravelButtonClick` fades and travels in one call.

**How long:** of the 87 live stops whose cause is known (13 to 22 December, counted by the agent of finding 2074), 37 were doors, the longest 8.5 s, and 7 trips or teleports outdoors, the longest 14.9 s. All 87 were file reads. The next build fetches the landing while the travel list is open (OT3-1697), so trips get shorter; how much is not measured (s1612, `[cell] load to=` lines).

**The mend for trips (OT3-3175, written, not yet seen in a game):** the click raises the signal; two frames later the trip is paid and made (`mwgui/tripdelay.hpp`, `TravelWindow::updateWaitingTrip`). The window stays open for those two frames: the party's offer to follow counts 3 s from its close, and a load can take longer. Escape in between calls the trip off, nothing is paid. Tested with the page's own watcher at 7 to 120 ms a frame, engine before or after the page (`tripscreen.test.ts`): with one frame less the screen is not always drawn. Below about 4 frames a second the page takes the screen away too early (its rule for a door that stays shut, 250 ms) and it is as before. s1612 now says whether the screen stood before the freeze. Recall, the Interventions and Follow need the same delay in the spell and in the script: a second step, section 8.

## 2. After finding 2074

Counted by its agent on 1,324 rooms: the middle one needs 2.4 MB in 87 pieces, the page fetched about 100 MB around them. At 25 Mbit/s 2.4 MB are about 0.8 s, most of it while the player walks to the door. **What remains is the work of the load itself**: reading models, building bodies, uploading. No number exists for it: our logs hold no `[cell] load to=` line yet. The noon build writes one a load.

**A hold until the near things are there, or a fade for each thing? Neither is needed.** A thing is not drawn half: the engine reads its files before it places it. The only gap was a shader still being made, and for that the black already waits. A fade for each thing would need every material twice (blended), for a fault that is gone.

## 3. The view that draws in (rows 3 and 4)

`viewdistctl.lua` shortens the view when frames are slow, 1,024 units a step, at the earliest 3 s after a load, and lengthens it when there is time to spare. I ran the real file with made-up frame times.

**Row 4.** Indoors there is always time to spare, so the view climbs back to full. Outside, the street is as heavy as before, and it comes down again:

| tier, frame at full view | in the street | after 30 s in a shop | then outside |
|---|---|---|---|
| mid, 28 ms | 7,168 | 12,288 | five steps in 11 s |
| mid, 33 ms | 6,144 | 12,288 | six steps in 14 s |
| low, 28 ms | 4,096 | 8,192 | four steps in 9 s |
| mid or low, 24 ms | 10,240 or 6,144 | full | two steps in 5 s |

The fog glides, so it is no jump, but the land comes closer while one looks at it, and frames are slow until it is done. **Mend:** two numbers instead of one, for rooms and for outdoors; at a door the other one is taken up. A change of place outdoors by a trip keeps the number, as today. A few lines of client Lua, no cost. Original: one fixed distance, nothing moves.

**Row 3.** A step only counts if frames get 3% faster. At 16,384 units a step was 6% of the view, at 24,576 it is 4%, and what the longer view costs is spread thin. The draws are 15 to 30% more at 24,576 than at 16,384 (counted, s994):

| draws | frame at full view | today, after five minutes | with steps of 2,048 |
|---|---|---|---|
| +15% | 33 ms | gives up: 24,576 units, 33 ms | 12,288 units, 26.5 ms |
| +22% | 45 ms | gives up: 24,576 units, 45 ms | 12,288 units, 33 ms |
| +30% | 33 ms | 12,288 units, 21.6 ms | the same |

**Mended the same morning** (`87e143453`, OT3-3177): the step is a twelfth of the tier's distance, 2,048 on high, 1,024 elsewhere. Not seen in the game. The way back without a build: `[fx] off = ["vd24k"]`.

## 4. Relief that comes with the second visit (row 5)

Relief and shine are made from the game's textures while one plays, at most one texture a frame and only when there is time. They are **used the next time a place is loaded** (`generatedmaps.hpp`). So nothing sharpens before one's eyes. But every room is flat on the first visit, and the first hour consists of first visits. A place loaded later can show relief on a stone that lies flat in the place next to it.

- Making them during the load: 3 ms a texture on mid, 11 on high (measured on the host; slower in the browser). A room with 30 textures would load 0.1 to 0.3 s longer, more in the browser. Not proposed.
- **Kept on the player's disk (OT3-2514)** they are there from the second session on, made on their own thread (OT3-2513) sooner in the first. Both are merged for January, not run in a browser yet.
- Putting them on what already stands would be a visible change of the wall in front of one. Not proposed.
- **For whoever judges pictures:** relief can only be seen in a place entered twice.

## 5. The eye that adapts (row 6)

Computed from the shader's rates (light 2 a second, dark 0.5 a second), worst case, from a dark room (half a stop brighter) to a glaring place (one stop darker) and back. The time runs from the end of the freeze; the loading screen is gone at 1.2 s.

| | at 0.6 s | at 1.2 s | at 3 s | at 5 s |
|---|---|---|---|---|
| out into glare, still too bright by | 0.45 stops | **0.14** | 0 | 0 |
| in from glare, still too dark by | 1.1 | **0.8** | 0.33 | 0.12 |

**So going out needs nothing**; the loading screen hides it (the older note said 1 to 1.5 s). Going in is seen in the worst case only: most places lie inside the band in which the eye does nothing. If s2198 shows it as a fault, let it start half way at a change of place. The original has no such effect; whoever dislikes it has `?adapt=0`.

## 6. People

- In nine of ten rooms the server has their places in under 0.1 s, so they are right before the screen clears ([the older note](first-thirty-seconds-and-doors.md), section 3).
- **They fade in at the edge of their range**, over the last tenth of it: 2,765 to 3,072 units on low, 6,451 to 7,168 on mid and high (`Actors::updateVisibility`). [`actors-low-tier-pop-in.md`](actors-low-tier-pop-in.md) said they appear from nothing; that was wrong. On low they still come late.
- **They breathe in step.** Whoever is loaded begins the idle movement at its first picture (`character.cpp`, `refreshIdleAnims`, start 0), all in the same frame. Guards side by side then move alike until one of them does something else. Upstream OpenMW does the same; the original I have not checked. Mend: a random start for the plain idle movement, on clients only, never for a scripted one or a dance. One line, no cost, P3.

## 7. Looked at and found calm

- **Fires and smoke:** the files bring their first particles along. Of 345 particle systems in the game's models, 240 start at three quarters of their full number or more. Empty at first are the log pile, one fire pit, some steam and the collapse of a cave. They fill in 1 to 2.5 s, half of it behind the loading screen.
- **Ground:** blended pictures of far ground are made in the frame that first shows them, not later. It costs time, not calm.
- **Weather, fog, wet ground:** right at arrival (mended: OT3-2850).

## 8. Recall, the Interventions and Follow: why not with the strider's few lines

**Written in January (OT3-3272), not seen in a game, engine bake.** The spell asks `mwmp/teleportwait.hpp` every frame before anything of it is
done, and goes in the third; whatever takes the spell away takes the wait with it. Follow and an accepted invite wait two updates in
`kit.travelBeside` (`global.lua`), at once when the game is paused; a respawn in between wins. A staff move and a respawn still raise no
screen. Tests: `spellscreen3272.test.ts`, Lua runner (OT3-3272, findings 800 and 803). The table below is what it had to look out for.

Read on 23 December at `ef63f75fd`, nothing run. **The page needs nothing new**: its watcher takes any changed `cellLoad` value. What is
missing is somebody who raises it two frames before the move, and there the trip's code does not fit: it hangs on the Travel window.

| | who makes the move | what it needs | what can go wrong |
|---|---|---|---|
| **Recall, both Interventions** | the spell, in the frame it takes effect (`spelleffects.cpp`, `applyMagicEffect`) | the effect waits two frames. There is a place for it: with a menu open the same function returns before anything is done and tries again next frame. The same return, for the player only, until the wait is over | two such effects in one spell must not count one frame twice; death, Dispel, a loaded game or "teleporting is off" in between; no mark set, or the spell absorbed: no screen; the simulator's copy of the player must not wait |
| **Follow** | `MP_PartyFollowGo` in `global.lua`: teleport in the event itself | raise the signal, move two updates later | **the fare is paid before**: a move that gets lost costs gold. Scripts do not update while the game is paused. The login's hold and the "ordered move" (findings 800, 1241) expect the teleport at once |

An accepted invite and a staff move go the same way as Follow and raise no screen either.

**Size:** two files, about 40 lines, and tests for each case in the last column. Not for the last evening before a release: a Recall that
does not come, or a fare without a journey, is worse than a picture that stands still.

## Order

1. OT3-3175 is in the Christmas build; the same for Recall, the Interventions and Follow after Christmas (section 8, OT3-3272). (OT3-3177 is merged.)
2. Row 4: mended, OT3-3220.
3. Rows 5 and 7 after Christmas; row 6 after s2198.

Scripts: `~/opentes3-work/tmp-p348/door.lua`, `step.lua`, `fire.py`.
