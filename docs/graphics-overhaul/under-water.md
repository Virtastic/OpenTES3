# Under water: what a swimmer sees (pass 353)

OT3-1065, notes only, 2026-12-23, 17:30 UTC. Code of `8357ca905`. Replaces the "today" part of [`archive/underwater-view-diving.md`](archive/underwater-view-diving.md), whose ideas U3, U4 and U7 still stand.

**How sure.** *Read*: from the code or the game's data. *Computed*: worked out from them. *Seen*: rows 1 and 2, on 23 December, in the first five pictures ever taken under water. The other rows still wait for one, and there is none of the original.

**In short**

- **The first water a new player swims in is rust-brown inside, on every tier and both renderers** (computed, OT3-3301). From above the same water is olive.
- **A dive is darker than in the original at every hour but 13:00, and in rain it is as dark at noon as at midnight** (computed, same ticket).
- Both mends cost nothing, need an engine bake and no new shader. Two drafts exist; agent a25c730b22ff648a3 is taking them to commits for the Christmas build.
- Everything else under water is as in the original or a wish for later.

## 1. What one sees, in the order of the eye

**Seen on 23 December** (`65b8c54f`, s2215, WebGPU, high, five pictures): rows 1 and 2 are true. Open water in the creek at noon 76, 49, 28 (computed below: 82, 48, 24). By the docks the whole picture is 71, 65, 62 at noon, 45, 41, 39 at 9:00 and 33, 32, 29 in rain. Both mends (`7a8a1c5ee`, `e806d2908`) go into the build of that night; the same five pictures play again on it, without the stronger colours (`daycolour=0`), so that the figures here hold. Expected of open water in the creek at noon: 41, 56, 32 on the picture (33, 48, 24 below is the colour of the fog alone).

| # | what | tiers | how sure | mend | cost a frame |
|---|---|---|---|---|---|
| 1 | **Brown instead of green** in the creek, at the dock and in the channels of the Bitter Coast; a mauve cast on the north coast, in the West Gash and off Solstheim | all | computed | draft A of OT3-3301 | 0 |
| 2 | **Too dark**: 43% of the light at 9:00, 57% at 16:00, 30% all day in rain, thunder, fog and overcast | all | computed | draft B of OT3-3301 | 0 |
| 3 | **The light pattern on the bottom goes out** the moment the eye goes under: the water's surface draws it, and only for an eye above | mid, high (low never has it) | read | OT3-1353: the pattern in a pass of its own | about 0.1 ms, under water only (old estimate) |
| 4 | **Looking up:** beyond a circle overhead the surface should mirror the dark depths. Mid and high do that; low mirrors the bright sky | low | read | the one line for low needs a new water shader, so not alone | 0 |
| 5 | **People and creatures end at 3,072 units on low.** The fog there hides 77%, so a slaughterfish turns up as a faint shape, not out of nothing | low | computed | none; it matters less than on land | - |
| 6 | **Going under and coming up is a cut**: one frame clear, the next 60% fog. No splash, no drops, no line of water across the picture | all | read | as in the original; splashes are OT3-1207, a look decision | - |
| 7 | **Red does not fade with depth**: a red kollop is as red at 20 m as at the surface, only paler | all | read | OT3-1348, a look decision, after Christmas | 0.2 to 0.3 ms on mid and high, under water only (old estimate) |

**In order (read):** how far one sees (7,168 units, 60% fog at the eye by day, as in the original; `?uwfog=0` is the old wall at 2,458); rain and snow stop at the surface; sun rays and contact shadows are off under water; nothing behind the fog is drawn, which makes a dive cheaper than the shore.

## 2. Why it is brown

The engine takes the original's colour under water (85% of `Water_UnderwaterColor` and 15% of the weather's fog) and multiplies it by "this water's deep colour divided by the clear coast's" (`regionTint`, `waterlook.hpp`). The clear coast has next to no red (0.02), so a little red in another water becomes a large factor: 3.5 for the swamp, held at 2.

| clear weather, 13:00 | red, green, blue today | with draft A |
|---|---|---|
| clear coast, and the original everywhere | 41, 60, 70 | the same |
| **swamp: Seyda Neen's creek and dock, Hla Oad** | **82, 48, 24** | 33, 48, 24 |
| north coast, West Gash | 41, 36, 48 | 25, 36, 48 |
| Solstheim | 41, 30, 43 | 21, 30, 43 |

Draft A: red never stronger than green.

**Where** (counted on the game's land):

- All 767 of 767 water points deeper than 64 units within 4,096 units of the dock have more red than green. So have all points round the start and round Hla Oad.
- In the open bay it is right: of the water deeper than 128 units in the twelve cells round the village, 74% is nearly clear water and 17% strongly swamp.

**Since when:** the formula is in the live build (hotfix 13) too. OT3-2416 made Seyda Neen's harbour clear water on 22 December; OT3-2984 gave it back to the swamp on 23 December, rightly, because from above it was turquoise.

**Why no test saw it:** the test asked only for more green than blue.

## 3. Why it is dark

The light under water was meant to follow the sun (OT3-1335), but it is fed the sun's *glare*. That is a triangle over the day: 0 at 6:00, full at 13:00, 0 at 20:00. It is also a quarter in fog and nothing in rain, thunder and overcast. The result never goes below 0.3, which is the value for night.

| | 9:00 | 13:00 | 16:00 | midnight |
|---|---|---|---|---|
| clear, cloudy (70 of 100 rolls of the weather at Seyda Neen) | 0.43 | 1 | 0.57 | 0.3 |
| fog, rain, thunder (30 of 100) | 0.3 | 0.3 | 0.3 | 0.3 |
| **with draft B, any weather** | 1 | 1 | 1 | 0.3 |

Rain at noon in clear-coast water: 8, 13, 15 of 255 today, 28, 44, 50 in the original and with draft B. The weather is part of the original's colour already, so taking it off again counted it twice.

**Night stays darker than the original on purpose:** about 3, 8, 10 against 12, 27, 33 (OT3-1335). About four in ten newcomers arrive in the dark, so that choice deserves a picture too. On tiers where the picture adapts to the dark, some of this is lifted again; I have not computed how much.

## 4. Flooded rooms

Caves have a water of their own whose tint also holds more red than green (1.5, 0.4, 0.35). Draft A makes it 0.4, 0.4, 0.35: no longer reddish, but darker still. The original tints rooms not at all. **A question for the maintainer, after Christmas:** no tint indoors, as in the original? One line, no cost.

## 5. Pictures

| what | who | shows |
|---|---|---|
| s2215 `dive-clear`, `dive-rain` (step `fivelooks`, tonight if there is room; high, WebGPU) | booked | the light (section 3). **Not the brown:** its spot has a swamp share of 0.07 |
| the same at x -8848, y -72480 (floor 208 units deep, 1,435 units from the dock, swamp share 1.00) | **nobody yet** | the colour (section 2) |
| that spot on low, looking up; and by night | nobody yet | rows 4 and 5, and the night value |

**Good:** green murk at the dock, brighter at noon in rain than at midnight. **Fault:** brown or violet haze.

## 6. What the rebuild changes

Nothing for sections 2 and 3: both are numbers the engine hands to any renderer. Rows 3, 4 and 7 want one pass that runs only under water. It is worth writing once, for the new engine, not before.

## 7. The three gaps

What no note covered, or only in pieces, ranked by what a newcomer meets in the first hour (my judgement):

1. **Under water** (this note).
2. **The own figure from behind.** Third person has no note at all: how the figure stands, turns, casts its shadow and meets walls, and what the camera shows when it is pressed against one. Only first person has one ([`first-person-view.md`](first-person-view.md)).
3. **A fight as one picture:** swing, hit, blood, fall, the body, and the same fight on a friend's screen. The pieces are spread over [`differs-from-the-original.md`](differs-from-the-original.md), [`magic-against-the-original.md`](magic-against-the-original.md) and the look plans; nobody has put them together by tier.

**The coordinator's three candidates:**

- *People close up in a talk* is covered, by [`faces-in-a-talk.md`](faces-in-a-talk.md), [`people-up-close.md`](people-up-close.md) and [`faces-hair-clothes-counted.md`](faces-hair-clothes-counted.md). What is missing there is a picture, not a note.
- *The view from a moving boat or strider* does not exist: the game puts the traveller down at the other end ([`first-ten-seconds.md`](first-ten-seconds.md)).
- *Rooms lit by one fire* are partly covered by [`interiors-room-by-room.md`](interiors-room-by-room.md), which goes by kind of room and not by number of lights. A fair fourth.
