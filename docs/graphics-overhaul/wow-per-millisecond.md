# What would make a new player say "wow", for each millisecond (pass 343)

> The order of work since pass 357: [`plan-january.md`](plan-january.md).

OT3-1065, notes only, 2026-12-23. The first ten minutes on a mid-range machine, original textures only. It ranks what the notes already hold and adds what they missed. Faults on the way from the ship to Balmora: [`first-ten-minutes.md`](first-ten-minutes.md). The lists for each tier: [`INDEX.md`](INDEX.md), section 1.

**In short:** the best thing we have is built, was approved as an idea, and is on no list: **trees and plants that move in the wind** (`?wind=1`, OT3-1253). It is off on every tier, waiting for a look at its pictures. They exist, and the morning checklist does not ask about them.

## 1. The ranking

"Seen" = in a picture of our game. No cost below was timed on a quiet machine.

| # | what | what a new player notices | cost a frame, mid and high | cost on low | state |
|---|---|---|---|---|---|
| 1 | **Wind in the plants** (`?wind=1`, OT3-1253) | the first view off the boat is alive; in a storm the trees bend | 0.1 to 0.15 ms of graphics (estimate); 19 to 40 more draws of 1,435 to 2,043 (counted, high); four bytes a plant vertex | not estimated | in code, off. Pictures: section 2 |
| 2 | **Stronger colours by day** (`?daycolour=1`, OT3-2529) | sky and ground closer to the original | next to 0 | the same | in code, off; needs a picture pair and a yes |
| 3 | **Rooms with a lit and a dark side** (`?roomshape=1`, OT3-2791) | caves and tombs stop being evenly grey | none | none | in code, off; needs a picture |
| 4 | **A lighter, coloured shallow** (`?shore=1`, OT3-2067) | the first walk is along water. On low it also softens the hard cut at the bank; mid and high have a fairly soft edge already (seen, s2145) | 0.02 ms (estimate) | 0.4 ms (computed) | in code, off; idea approved (row 41); needs a picture pair |
| 5 | **People who ease from one movement into the next** (`?animblend=1`, OT3-2570) | nobody snaps | under 0.1 ms of main thread (computed) | the same | in code, off; two engine faults first (OT3-2571) |
| 6 | **Soft edges on near leaves** | trees stop looking like punched sheets | 10 to 42 draws, 5 to 7% of the screen drawn again; not timed | no | idea, modelled: [`leaves-black-cards-and-soft-rim.md`](leaves-black-cards-and-soft-rim.md) |
| 7 | **The ship and the houses in the water** (`?mirror=1`, OT3-2417) | the largest single effect at the dock | 2.5 to 5 ms (old measurement, with a wrong clip plane) | no | in code, off, never on integrated graphics; **wait for rebuild 2** |

**2 to 5 are on the lists already.** New here: 1 and 6, and the order.

## 2. The wind, from its pictures

`~/opentes3-work/logs/rc-e737b718/looks-ask-outdoor/wind-high-*`, WebGPU, high, build `e737b718`. Each view has two or three pictures in a row, so motion can be counted: the share of pixels that change by 12 levels or more from one picture to the next.

| view | wind off | wind on |
|---|---|---|
| Ascadian Isles, clear | 0.1 to 0.2% | 2.3 to 3.2% |
| Ascadian Isles, thunderstorm | 3.0 to 3.7% (rain) | 6.1 to 6.7% |
| trees, thunderstorm | 2.6 to 2.7% | 4.0 to 4.1% |
| Bitter Coast, clear | 0.2% | 0.4 to 0.5% |
| fog | 0% | 0%, as intended |

- **Seen:** plants moved, no card torn off, shadows still on the ground. Animals and people are in some views and add to the share.
- **Not seen:** the motion itself. Stills cannot show whether it swings or twitches.
- **The frame times beside them prove nothing:** the machine was busy, and the run with wind was the faster one.
- **The black leaves in these pictures** are another fault, mended since (OT3-1542).
- **The glaring leaf in the storm** (`wind-high-wind-isles-storm-after.png`, bottom centre) fits the rain highlight of OT3-2474. Its mend `5c8825574` is in `60271e3a8`. Look once at a bush in rain on the new build.

**Recommendation:** one minute of watching with `?wind=1` on the release build, in clear weather and in a storm. If it swings and does not twitch, turn it on for mid and high. That is one line in the page's table (`omwOutdoorLooks` in `play/index.html`), no bake; page changes end on 24 December, 08:00 UTC. Low after a timing. Without that minute it stays off.

**How it is being answered (23 December):** two films of 12 seconds, clear and storm, from the noon build on low, in the step that takes the lighter rain's pictures (`f4cc8c4a4`); question 5f of `~/opentes3-work/picture-checklist.md`. After a yes the shadows on mid and high are looked at before it is switched on.

## 2a. What else is built, off, and on no list

Every switch of the page held against the notes and the checklist. Besides the wind, three were on no list of things to decide:

| what | what a player gets | cost | what it needs |
|---|---|---|---|
| **Gentler dawn and dusk** (`?todease=1`, OT3-1515) | the same colours at the same hours, without the moments where the change starts or stops at once. **Small:** at most 24 of 255 in the haze, 16 to 18 in the sky, 9 or 10 in the shade (computed, clear and cloudy) | none on any tier | its five pictures in s2009, never taken. No risk to speak of |
| **Snow that stays in its place in a blizzard** (`?blizzard=1`, OT3-1651) | one walks through the flakes; today they travel with the player. Solstheim only | none | three scenes in s2009, one with a clip, never taken |
| **No sky drawn under the water's surface** (`?watercut=1`, OT3-2486) | nothing to see: that is the point | **saves** 0.1 ms, 3 or 4 draws by day and 10 to 12 at night (computed) | four pairs in s2009 that must be alike |

None is worth card time before Christmas. After it, one run: `OUTDOOR_LOOKS=todease,blizzard,watercut`, three boots, about 25 minutes (an estimate: half of the plan's 46).

## 3. Against desktop OpenMW

A fresh desktop install has post-processing off, the water shader off, distant land off, no smoothing of edges and a view of 7,168 units (read, `openmw/files/settings-default.cfg`). **Mid and high are ahead of it in nearly everything.** Where we are behind:

| what | desktop | here | worth it? |
|---|---|---|---|
| **People in single player, mid and high** | seen to 7,168 units | **4,096** (online 7,168; low 3,072) | see below |
| **Reflections of land and houses** | once the player turns the water shader on | sky only | rank 7; rebuild 2 |
| Leaves | blended, soft | cut out, hard | rank 6 |
| Small things far off | dropped under 2 pixels | under 3 pixels | hardly seen; leave it |
| Doors and next cells loaded ahead | on | off, because here it would run on the main thread | leave it; it costs steadiness |
| Brightness | 1.0 | 1.2 | known, row 71; `?daycolour=1` answers most of it |
| Darkest a room may get | 0.08 | 0.25 | known; `?roomshape=1` |

**The people, counted** from `Morrowind.esm` (walls and quests ignored), within 4,096 and 7,168 units: Seyda Neen 11 and 13, Balmora 4 to 8 and 10 to 16, Ald-ruhn 10 and 16, Suran 5 and 8, Vivec's Foreign Quarter 2 and 4, Sadrith Mora 13 and 15, Pelagiad 7 and 8. So in Seyda Neen nobody would notice; in Balmora and Ald-ruhn six to eight people are missing in the distance. A drawn person cost 0.59 ms of main thread on high (live, 17 sessions, hotfix 13), so six to eight could cost up to 3.5 to 4.7 ms if all were in view. **Leave it until rebuild 3**, then use one range for both games.

## 4. How sure

Seen: the wind stills, hard leaves, missing reflections, the hard shoreline on low. Counted: people, trees, draws. Computed or estimated: every millisecond except the two marked as measured. Nothing here has been seen in the build players will get. Licence: nothing new is shipped. Multiplayer: nothing changes but the people's range.
