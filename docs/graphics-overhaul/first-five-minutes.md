# The first five minutes: what still looks poor (one page, pass 331, brought up to date in pass 333)

OT3-1065, notes only, 2026-12-23. From the web address to the first steps in Seyda Neen by day, with the original textures and shapes. **Most noticeable first.** What has already been repaired and only waits for the next build is not here
(white minimap, grey sails, surf on the creek, stripes on walls, jagged edges of the figure in character creation; since 23 December also: moons of the right size, people and creatures that
make gestures and sounds while they stand, and torches only where it is dark). That build comes on 23 December after 12:00 UTC; nobody has seen it yet.

**How sure.** *Seen*: in a picture of 22 December. *Measured*: in the live log. *Expected*: from the files or the code; nobody has looked. **There is no picture of the ship, character creation or the census office at all.** The order is my judgement.

| # | what a new player notices | who | how sure | cheapest cure | switch or ticket |
|---|---|---|---|---|---|
| 1 | **A black page with a bar.** 22 seconds on a fast line, 3 min 40 s on a slow one | everybody | measured | send the files in the order the game asks for them: a quarter of the time on a test bench. Built | OT3-2208. **Waits for your legal answer** (row 66) |
| 2 | **The picture freezes for 1 to 13 seconds** at the hatch, on the way out of the ship | everybody, once | measured, 15 sessions | two of three causes are repaired in the next build; measure what is left | finding 1214, test s905 |
| 3 | **People jerk from one movement into the next**: Jiub, the guard, everybody after them | everybody, always | known from the code | let them ease over. It is there, but has two faults to repair first | `?animblend=1`, OT3-2570, OT3-2571. After Christmas |
| 4 | **The sky and the ground are paler** than in the original, in the first view outside | everybody | seen | the finished correction. Costs next to nothing | `?daycolour=1`, OT3-2529. **Waits for your yes** (row 71, picture on 23 December) |
| 5 | **Blurred walls and crates** close to the eye on the ship: at least 30 of its 42 textures are 128 pixels or smaller | everybody | expected | fine grain up close: on in the next build for mid and high with a real graphics card. Others see no change | `?grain=0` turns it off, OT3-2213 |
| 6 | **Things appear as one walks**: on low people at about 43 m (at the silt strider of Balmora 9 of 15 are missing, counted), on mid plants, posts and barrels at the edge of a cell | low, mid | computed | mid: show small things from further off, one number on the page. Low: only with the new engine | OT3-2607, OT3-2632; low: rebuild step 3 |
| 7 | **Corners on round things**: barrels, posts, pots, masts | everybody | seen in other places | rounder shapes made from the original ones. Built, not in the Christmas release | `?meshround=1`, OT3-2501 |
| 8 | **The water meets the shore in a hard line** | low | expected | a soft shoreline, 0.4 ms of the graphics card (computed) | `?shore=1`; try it on a small laptop first (s2097) |
| 9 | **Leaves with stairs for edges** | everybody | seen (corrected in pass 345: roofs and ropes are smooth on mid and low too) | softer leaves cost 53 to 60 draws a tree: new engine | OT3-1126. High gets a finer way of smoothing, OT3-2069 |
| 10 | **The start page is bare**: text on black, narrow on a large screen | everybody, some seconds | seen | larger type on wide screens, one or two hours. No new build of the game | no ticket; after Christmas |

**Blocky faces and hands** belong here too. There is no cheap cure with the original shapes, so there is no row.

## What I would do

1. **Answer rows 66 and 71.** Nothing else here changes so much for a single word from you.
2. **Let s905 say what is left of the freeze.** Of all these, it is the one that looks like a broken game.
3. **Take the pictures nobody has taken:** the ship, character creation and the census office (draft s2165, 30 to 40 minutes on the graphics card, never run). Two things to look for: whether people stand out in the brown hold, and whether the strong yellow light of the office burns the walls.
4. Everything else after Christmas, in this order.

**The first hour, place by place and in pictures, with the weather nobody had looked at (pass 345):** [`first-hour-look.md`](first-hour-look.md).

Details, causes and the path to Balmora: [`first-ten-minutes.md`](first-ten-minutes.md).
