# The first 30 seconds, and the first seconds after a door (passes 340 and 341)

OT3-1065, notes only, 2026-12-23. Read at `e1980d5cb`. What comes in late, flashes or is drawn wrong first. **Nobody has filmed it**: everything below is read in the code, except where it says measured.
**Goes on in [`first-ten-seconds.md`](first-ten-seconds.md) (pass 348)**, which corrects row 6: going out is hidden by the loading screen, only going in can be seen.
Before this: [`first-five-minutes.md`](first-five-minutes.md). How long a door takes: [`loading-cell-travel-transitions.md`](loading-cell-travel-transitions.md).

## 1. What covers the picture

- **Entering the world:** the page's loading screen stays until the world is simulated, then 1.5 s more (5 s if the world had to start), and until the place has a simulator and a first update of its people came. At most 10 s beyond that (`holdUntilSimulated`, `play/index.html`).
- **A door:** the screen goes about 0.6 s after the picture moves again (`watchCellLoad`). It asks only whether the world is simulated, **not** whether this room is.

## 2. What a player can notice, most noticeable first

| # | what | when | cause | smallest mend | state |
|---|---|---|---|---|---|
| 1 | The picture stands still for 1 to 13 s at the ship's hatch | once | finding 1214 (measured, live) | two of three causes are mended | next build; s905 measures it |
| 2 | Things are missing for a moment, then there | first visit, WebGPU | a draw whose pipeline is not ready is left out. The loading screen waits at most 3 s, for the first 64 of the shipped list. Ground is made on the spot | record the full list: s2096 | finding 830; list not recorded yet |
| 3 | The dead stood up and fell, doors swung open, running spells were cast again, torches burned by day | boot and doors | copies played what was old news | none left | merged: OT3-2679, 2718, 2695, 2714, 2669. Not seen |
| 4 | People stand at their starting places and then jump to where they are | doors | the 0.6 s above | see section 3: probably not worth it | measured in part |
| 5 | Where it already rains the ground was dry and darkened over 30 s; from rain into a dry place it stayed wet for up to 3 minutes | doors, travel, login; mid and high | the wetness followed the rain slowly, whatever had happened | take the rain's value at once when it jumps or when the player comes outside | OT3-2850, merged `a0b47bed2` (engine). Read, not seen |
| 6 | Too bright for 1 to 1.5 s going out, a little too dark for some seconds going in | doors, only with a discrete graphics card (HDR) | eye adaptation carries over from the old room: falls at 2/s, rises at 0.5/s | take the goal at once after a change of place | **a choice**: it is what the effect is for. At most half a stop up, one down |
| 7 | A friend appears with a stand-in body | a friend comes into view | their look has not come after 2.5 s | none: later it is put right | rare |
| 8 | A friend appears without clothes | a friend comes into view | their things are put on by an event after the body is placed: one frame, 16 ms to 100 ms. If the files are missing, up to 6 s (finding 927) | keep the body hidden until its things are on | from the order in the code; nobody reported it. Left alone on purpose: one frame, and the mend touches how every body is built |

**In order:** sky, fog and weather are the right ones in the first picture, because the told weather is set at arrival. Distant ground is loaded behind the loading screen. Grass is off by default.
**Corrected in pass 341: storms do not start empty.** Pass 340 said ash needs 3 to 4 s to fill up. The meshes carry saved particles, spread over their whole life, and the loader creates them at once (`handleParticleInitialState`). Counted in the retail files: ash 56 puffs and 98 small ones, blight 54 and 96, snow 1,172 of 2,000, blizzard 697 and 108. Nothing to mend.
**Read in pass 341, no fault found:** the pictures behind the water (what lies under it, the sky in it), the sky behind the far land and the shadow map are made in the same frame that uses them, so none shows the place before the door. Old rings on the water are dropped by the jump. Whether shadows are on is asked anew each frame.
**Not checked:** lamps beyond OT3-2669.

## 3. Do people jump after a door? (measured in part)

From nine days of the live server's log (13 to 22 December, hotfix 13), the time from "a player changed place" to "the simulator holds that place":

| | changes | already held | took over 0.5 s | longest of those |
|---|---|---|---|---|
| into rooms | 142 | 32 | 7 (5%) | 2.3 s |
| outdoors | 346 | 293 | 12 (3%) | 2.4 s |

Half of the rooms that were not held were held within 0.04 s, nine in ten within 0.09 s (outdoors 1.4 s, of the 53 that were not held). So behind a door into a room the 0.6 s is nearly always enough on the server's side. The way to the player and the first update come on top and are not in this log.
In the seven slow rooms the simulator had to load the place too, so its people start where the player's do: a small jump at most. **A longer wait at every door would cost everybody time for this. Not proposed.**
Left out: the changes to the map's cell 0,0, which a player only passes for 0.1 to 0.3 s on arrival. The ship and the census office are never held, by design.

## 4. Four mends without a picture

| mend | what shows it |
|---|---|
| the dead lie still (OT3-2679, 2718) | s2187, about 11 minutes; judges by the engine's own lines and leaves pictures. On the night list of the noon build, off until its branch is merged |
| the flash of a summon (OT3-2680), a friend's own magic (OT3-2684), the glow on hands (OT3-2681, 2751) | s2197, being written by the scenario agent: two clients, bursts of pictures from the key press, on the friend's screen and the caster's. Fails only if a cast did not take or a picture is missing; the look is judged by eye |

## 5. Next

1. **s2198** (OT3-2852, written, not run): films the first 30 s and four doors on low and high, a picture every 200 ms. It can settle rows 2, 4, 6, 7 and 8. **Not row 5** (corrected in pass 342): its storm is ash, which wets nothing, and low has no wet ground at all. Draft `ot3-2852-s2198-rain-on-high.diff`: ash on low, rain on high. It stands in the last block of the night list, so not before the night of 23 to 24 December.
2. The pictures of s2197 and s2187, when they have run.
