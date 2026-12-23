# After Christmas: ten looks for a yes or no

> The order of work since pass 357: [`plan-january.md`](plan-january.md).

OT3-1065, notes only, 2026-12-23 (pass 352). Two minutes. Sorted by what the eye gets for the time it costs. Original textures only, and **low never pays**.
Costs are computed or estimated unless it says measured. **"Off"** means finished and in the release build, one line of the page after your yes. Nothing here has been judged on a release picture yet.

| # | what a player sees | tiers | cost a frame | ready? | look at first | advice | code name |
|---|---|---|---|---|---|---|---|
| 1 | **By day the sky is bluer, moss and leaves greener**, nearer to the original | all | none | off | the pairs of tonight, and one in cloudy weather: s2005 `daycolour`, s2009 `cloudyday`. Pale walls must not glare | **yes** | `daycolour`, OT3-2529 |
| 2 | **Dark caves and tombs keep their shape:** edges and door frames stand out of the black | all | none | off | s2005 `roomshape`, high and low. Still dark enough? | **yes** | `roomshape` |
| 3 | **Trees, reeds and flowers move in the wind**, more in a storm | mid, high; low only if its run shows no cost | graphics 0.1 to 0.15 ms | off | the films of s2009 `wind`. Trees must not look like rubber | **yes** | `wind`, OT3-1253 |
| 4 | **Grass, signposts and barrels no longer pop up** in front of a walker: at 5% of the cell borders instead of 22%, later 0.4% | mid (high has it, low cannot) | main thread 0.1 to 0.3 ms, under 2 MB | small page change on a side branch | a walk on mid into cell -1,-8, before and after, with frame time. **No scenario yet** | **yes** | `minSize` 0.005, then 0.003; OT3-2607, OT3-2632 |
| 5 | **Hills keep their shape as one comes near, and the ground stays sharp** to the horizon | hills: mid, high. Ground: mid | hills: no more draws, triangles far away times four, **time not measured**. Ground: 0.1 to 0.3 ms, saves about 17 MB | hills: off. Ground: only a test switch | s2009 `farhills`, mid and high, booked for 25 December. Yes if within 0.3 ms. Ground: the walk of row 4 | **yes, if the time is right** | `farhills`, OT3-1128; `complevel=1` |
| 6 | **Shallow water turns light and sandy, the waterline is soft** | mid, high (their edge is fairly soft already, the colour is new) | 0.02 ms (estimate) | off | s2009 `shore`, four places. At dusk it must not glow | **yes** | `shore`, OT3-2067 |
| 7 | **A town's lamp posts are there from afar**, and at night lamps ahead no longer switch on at once | posts: mid, high. Light: all | a few draws a town (guess); light: none | posts: off. Light: one page value | s2009 `farlamps`, four places. For the light, s64 must pass first | **yes** | `farlamps`, OT3-1406; `lightdist`, OT3-3298 |
| 8 | **People ease from one movement into the next** instead of snapping | all | main thread about 8 µs for each person who changes movement | **engine bake:** two faults to mend first | s2570, the same movements today and eased | **yes, after the mend.** On low only if s2570 shows no cost | `animblend`, OT3-2570, OT3-2571 |
| 9 | **Lit windows at night:** towns look lived in | all | a few steps on window panes, at most 52 small draws | **waits for rebuild step 2.** Rules and list of windows exist | nothing yet; it needs a scenario of its own | **yes to the idea** | OT3-1245 |
| 10 | **Shade has a shape:** eaves, walls and undersides differ, instead of one flat grey | all; most on low and built-in graphics | graphics about 0.1 ms, so **on low only if the rebuild has saved more** | **waits for rebuild step 2.** Not built | a pair by a house wall in the shade. It moves away from the original's flat light | **your taste**; I would try it | OT3-2884 |

**One question about something that is already on:** thin shadows where posts, walls and people touch the ground (`contact`, mid and high with a separate card, 0.3 to 0.5 ms). Nobody has judged them on dry ground. Look at s2005 `contact`. If in doubt, no: the server can switch them off without a build.

**Rows 1, 2 and 3 can still go into the release** if tonight's pictures please and the yes comes before pages close on 24 December, 08:00 UTC.

## What to drop, because the rebuild does it anyway

| do not build or finish | instead |
|---|---|
| the ground drawn in one pass on today's renderer (`groundpass`, OT3-1073) | step 2 draws it so |
| simpler far objects (`farshape`, OT3-1128) and any fade for far things on today's renderer | step 2 tests each thing by its size on screen; a fade is then nearly free |
| more people in view on low (today about 0.6 ms a person, measured on a busy machine) | step 3 |
| today's grass (`grass`, OT3-2494: it draws giant plates) | step 3 makes new grass, step 5 makes it thick |
| lit windows on today's renderer | step 2; the old way leaves Balmora's panes dark |

**Will be replaced later but is worth having now:** rows 4 and 5 and the lamp posts of row 7. They are page values, and step 2 takes over their work. Step 1 changes nothing you can see. Row 3 has to be carried into the new shader, or the trees stand still again.

## Large and later, no answer needed now

- **Softer edges of leaves** (OT3-1126): what one sees most and what costs most. Step 2 has the list of leaves at hand.
- **Light that bounces** in rooms and streets, steady lamp shadows: step 5. The largest change of all, and the dearest.
- **Banks and houses mirrored in the water** (`mirror`): finished and off, but it draws the land a second time. Ask again when step 2 has made room.
- **Rounder pots and posts** (`meshround`, OT3-2501), **puddles** (OT3-1250), **light through windows by day** (OT3-2476): on side branches, never timed.

More on each: [`christmas-look-review.md`](christmas-look-review.md) (rows 1 to 3), [`what-appears-late.md`](what-appears-late.md) (4, 5, 7), [`low-what-is-nearly-free.md`](low-what-is-nearly-free.md) (6, 10), [`windows-at-night.md`](windows-at-night.md) (9).
