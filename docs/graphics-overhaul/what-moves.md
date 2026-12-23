# What moves on the screen that should not (pass 350)

OT3-1065, notes only, 2026-12-23. Read at the tip `a99cae32d`. **Nobody has filmed any of it.** "Counted" and "computed" come from the retail files or from the engine's own formulas, "read" from the code alone.
"Original" is Morrowind as shipped, as far as OpenMW's code and notes describe it; it was not run here.

**In short.** Two things have one clear mend each: every sun shadow shivers while one stands still (new, finding 2162, mended for the release), and on mid small things and whole hills jump into place in front of a walker. The rest is as in the original, already mended, or waits for the new engine.

## 1. Ranked

"A minute" is a minute of running straight on: 273 units a second (Speed 40, Athletics 20, no load, retail settings), so 2.0 cells. Walking is half of that.

| # | what one sees | against the original | tier | how often | mend | cost | needs | priority |
|---|---|---|---|---|---|---|---|---|
| 1 | **Shadow edges shiver while one stands still** (section 2) | worse: it has no sun shadows | all; low within 7 m; by moonlight mid and high | in every frame under a clear sky | the grid goes along with the eye | 0 | engine | **P1**, finding 2162 (OT3-3264), merged as `64f30c14c`, not seen yet |
| 2 | **Small things appear at once** when the next cells load: grass tufts, signposts, barrels | the original's land ends at 7,168 units, in fog | mid | 0.43 a minute (counted: 21.7% of the ways into a cell, 8 px or more) | `TIER.minSize` 0.005, then 0.003 (OT3-2607, OT3-2632) | 0.1 to 0.3 ms main thread, 1.4 to 1.8 MB (computed) | page only | P2 |
| 3 | **Hills change shape** in front of a walker | it has no far land | mid, high | 4 px or more: 0.6 (mid), 0.7 (high) a minute. 8 px or more: 0.2 on both | `?farhills=1` (OT3-1128), off | triangles of far land times four, frame time not measured | page value; pictures on 25 December | P2 |
| 4 | **Far lamp posts and stoneflowers** appear between two borders, 8 to 15 px, 12,500 to 16,000 units away | it draws nothing there | high | about 1.5 a minute (counted) | none cheap; the new engine can fade them | - | rebuild, step 2 | P3 |
| 5 | **The picture stands still at a border** | loads there too | all, slow lines most | worst frame 0.24 s at the middle, 1 s or more at one in nine (live, 1 December, old build) | findings 1662 to 1664 and 2074 are merged | 0 | nothing new | see the live numbers after the release |
| 6 | **People change movement in one frame** | the same | all | at every start, stop, turn and blow: the worst bone turns 69 degrees (counted) | `?animblend=1` (OT3-2570) | about 8 µs a person while easing | engine: two faults first (OT3-2571) | P2, after Christmas |
| 7 | **The feet of running creatures slide** | worse | all | with every running guar, wolf or rat: 23 to 65 units within a stride (measured on the files, finding 1974) | the page's stride in step with the simulator's | - | engine and peer, OT3-3165 | P3 |
| 8 | **Ropes, masts and leaves flicker** as one walks | leaves worse, ropes alike | low, mid | in every step (modelled) | softening 0.75 (OT3-3219); soft rim (OT3-1126) | 0; leaves drawn twice | engine and shader bake | P3 |
| 9 | **Far land comes and goes** on a machine that just misses 50 frames a second | it has a fixed distance | slow machines | at most one step of 1,024 units (high 2,048) up and down again every 30 s; fewer once a step's price is known. The fog glides over 1.5 s | none needed | - | - | watch |
| 10 | People come out of nothing at 2,765 to 3,072 units | shown farther off | low | wherever somebody stands about: they fade in, nobody pops | rebuild 3 (`actors-low-tier-pop-in.md`) | - | - | P3 |
| 11 | Snowflakes hang still beside a runner | the same, by reading | all, blizzard | only on Solstheim | OT3-1651, off | 0 | page value | P3 |
| 12 | At dawn and dusk the colours change pace at once | the same | all | at the edges of the four windows of a day (48 minutes) | `?todease=1` (OT3-1515), off | 0 | page value | P3 |

## 2. The shadows (row 1)

- **Where:** `components/sceneutil/webshadowfit.hpp`, `fit()`, called from `MWShadowTechnique::computeShadowCameraSettings`. OT3-1415 rounds the place of the shadow map to whole points of the map, so that it stays put when the player turns. It measures that place from the world's zero point, along two axes that hang on the light.
- **Cause:** the sun goes on in every frame, about 0.1 degree a second, and the axes turn with it. Seyda Neen is 72,000 units from the zero point, so the measured place runs by about two points of the map in each frame, and up to about seven around noon (worked out by hand). The rounding then falls differently in every frame, and the edge of a still shadow lands on another place of the grid each time.
- **How much** (computed, 60 frames a second, roof edge 400 units up, player still; mean step of a shadow's edge from one frame to the next, in units, lowest and highest of Seyda Neen, Balmora and Vivec; before, then with the mend):

| hour | low | mid and high, near | mid and high, far |
|---|---|---|---|
| 9:00 | 0.16 to 0.39, then 0.05 | 0.08 to 0.31, then 0.05 | 0.53 to 0.79, then 0.06 |
| 12:54 | 0.30, then 0.01 | 0.19, then 0.01 | 0.46 to 0.52, then 0.005 |
| 14:00 | 0.28 to 0.40, then 0.015 | 0.19 to 0.26, then 0.015 | 0.38 to 0.61, then 0.02 |
| 16:00 | 0.39 to 0.51, then 0.02 | 0.32 to 0.40, then 0.025 | 0.55 to 1.02, then 0.03 |
| 19:00 | 2.05 to 2.28, then 0.12 | 1.22 to 1.35, then 0.09 | 2.4 to 4.6, then 0.06 |

- **Left:** near noon the mended grid still steps an edge once or twice a second (drawn by the mend's author). A second mend is being written (finding 2167).
- **Why nobody saw it:** s993, s1002, s2005 and s2009 stop the clock (`scale = 0`), because their pictures must be equal. Every shadow picture we have was taken under a sun that stands still.
- **Mend** (OT3-3264, merged as `64f30c14c`; engine, not seen in a running game): the grid goes along with the eye. In each frame its place grows by the eye's own step along that frame's axes, so it turns about the player instead of about the zero point. With the sun at rest it is today's grid, so turning and walking stay as steady as they are. My first idea, a rounded point near the player, was worse: the edge would still have stepped several times a second.
- **Proof:** s2226 tonight, on the build without the mend: 16 pictures with the clock running, 16 with it stopped, counting the points of the ground whose brightness turns three times or more. It reads the ground near 16:00, because near noon the mended grid steps too. Then the same on the build with the mend.

## 3. Standing still: the rest is right

Read, nothing here needs a mend:

- **Water edge:** the waterline wobbles by design, by the depth of the water; its waves run on a steady clock. The sky in the water is drawn before the picture it belongs to, in the same frame, so it is never late.
- **Clouds** glide, and a new weather's clouds are blended in over 29 to 67 s. **Stars** turn once in four days, as in the original; the small ones are never narrower than a pixel and a half, so they do not blink.
- **Rain and snow** fade in and out with the weather. **Ash and snow puffs** fade before the eye instead of vanishing in it (OT3-1260).
- **Lamps** flicker at the original's 15 steps a second. The sum of lamps on one thing is limited to 32, not 8; outdoors three pieces of land in Balmora go over it, far off (OT3-1045).
- **Trees, grass and banners** stand still, as in the original (`?wind=1` is off).
- **Moonlight:** the light changes from sun to moon while it is dimmed to nothing, so nobody sees it jump (mid, high).
- **Nothing changes its level of detail** while one stands still, except by row 9.

## 4. Four walks

| | what one meets |
|---|---|
| **Seyda Neen**, by day | row 1 at every house wall and post; row 5 at the borders; on low 3 to 4 of 13 people are not drawn |
| **Balmora** | rows 1, 2 and 3; on low 9 of 15 people by the strider are not drawn |
| **A cave** (Addamasartus) | rows 1 to 4 do not happen: no sun, no far land. The darkness opens over 2 to 3 s, at the first visit rock is flat until its relief is made (OT3-2513) |
| **A dungeon fight** | row 6 at every blow, row 7 with rats and guars. Mended and not yet seen: jerky turning (1754), walking past the goal and back (1405, 1917), bodies that jumped as they fell (1975), stops at the first blow's sound (1768) |

## 5. Films that settle it

1. **s2226, tonight:** row 1. It shows whether the shiver can be seen, and later whether the mend ends it.
2. **After Christmas, about five minutes (estimated):** mid, running north into cell -1,-8, a picture every 200 ms for 10 s, `?minsize=0.01` against `0.003`: row 2.
3. **After Christmas:** s2570, movements today and eased: row 6, once OT3-2571's engine faults are mended.

Tool for section 2: `~/opentes3-work/tmp-p348/move/shade.py`.
