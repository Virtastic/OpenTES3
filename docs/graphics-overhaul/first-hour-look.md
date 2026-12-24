# The first hour of a new player, as a picture (pass 345, kept up by pass 346)

OT3-1065, notes only, 2026-12-23, 08:15 UTC. What is new against the live build, for every player and not only a newcomer: [`release-look.md`](release-look.md). What a newcomer sees from the prison ship to Balmora, on WebGPU, on high, mid and low. Look decisions are the maintainer's; this page recommends.

**How sure.** *Seen*: I opened a picture of the game. *Computed*: drawn or worked out on the laptop's processor from the game's files, without people, shadows or relief. *Read*: from code or data only.
**"The original"** in pictures is our engine imitating it (s2145, column `retail`). There is no picture of the original program.

**In short**

- **On high and mid the first hour looks good.** The weakest things are hard leaves, pale colours by day, plants that never move, and dark towns at night.
- **On low one thing is wrong and not just plain:** the land ends in a white wall.
- **No look has ever been judged in cloudy weather**, and that is the weather of six hours in ten at Seyda Neen (section 2).
- **The ship, the race window and the census office have pictures since 24 December** (s2165, `65b8c54f`, high and low, 9:00, clear). Nothing black, missing or floating. That build did not yet have the looks switched on on 23 December.

## 1. Place by place

Builds: `fa9f1157` and `60271e3a` (22 December), `1152f3dc` (night of 23 December). Bold: the release candidate `65b8c54f`, 23 December, looked at 17:50 UTC.

| place | newest picture | good | dated or wrong | what cures it |
|---|---|---|---|---|
| **Prison ship** | **s2165, `65b8c54f`, high and low** | planks, hammocks, lanterns, people and the ladder can be told apart on both; on high the lanterns glow | low is dark: middle brightness 18 to 23 of 255, high 28 to 31, the original's light 11 to 12 (computed). High only: a smooth grey patch on a plank in the very first view, gone from the next spot | nothing before Christmas. `roomshape` changes **nothing** here (computed: the room's own light is already at our minimum); `daycolour` takes about 1 of 255 |
| **Character creation** | none on WebGPU since November, when the figure was missing (OT3-3074, mended for the noon build) | - | - | s1011, 13:30 today |
| **Census office** | **s2165, `65b8c54f`, high and low** | warm candles, clear shapes, clean faces; low nearly as bright as high | nothing found | `roomshape`: hardly a difference |
| **Dock, by day** | **s2005 `docks-noon`, `65b8c54f`, high**; low: s2145 `water`, `fa9f1157` | high: a far shore with trees where the original has fog; shadows of ropes on the planks | the ship is not mirrored in the water on any tier (the original shows its hull); low: empty horizon, flat blue water | `?mirror=1` (off, dear); low: `lowfog`, `shore` |
| **Seyda Neen, by day** | s2145 `street`, `fa9f1157`; s2003 and s2189, `60271e3a` | houses, thatch, big trees; high and mid: shadows of the bridge and trees | leaves like punched sheets, every tier; blurred ground close by; low: no shadows, a tree half dark and half white, white wall behind | low: `lowfog`. Leaves: OT3-1126, after Christmas |
| **Seyda Neen, low sun** | s1481, 20 to 25, `1152f3dc`, high, small | **the best pictures of all**: pink clouds, haze, silhouettes | tops of boulders pale (OT3-2885) | a look question, later |
| **Seyda Neen, by night** | s2005 `docks-moon`, `fa9f1157`, high | lit ship's lantern, shadows of ropes, moonlight | dark (half the picture is below 24 of 255); no window is lit | lit windows, OT3-1245 |
| **Arrille's shop** | **s2005 `arrille`, release candidate `65b8c54f`, high and low** | in order: golden flames, a small glow, metal shines on high, even walls without stripes | nothing found | - |
| **First cave, Addamasartus** (next to the village) | s1481, 01 to 14, `1152f3dc`, high, small | readable, torches give depth | rock evenly grey-brown; wood by the torch pink (mended, OT3-2898); far end one flat colour (mended, OT3-2729) | `roomshape`, slightly |
| **First tomb, Andrano** (same corner of the map) | none of this one. Computed, one view; two other tombs on low and high, 23 December, `65b8c54f`: readable, `roomshape` as computed, mild on low, clear on high | readable where the original is nearly black | flat | `roomshape`: door frame and wall edges stand out, **mild** |
| **Road, strider port** | none by day on a new build; at night 1 December | the lanterns of Balmora from the port are attractive | plants stand still; on low people appear at 43 m (counted) | `wind`; people: new engine |
| **Balmora, by day** | **s2005 `balmora-noon`, `-afternoon`, `65b8c54f`, high**; river 30 November | hills behind the town in haze; the river view is a postcard | hills cut off by fog on mid; pale moss and sky | `daycolour`: pair seen, better with it |
| **Balmora, by night** | **s2005 `balmora-moon`, `65b8c54f`, high**; `-moonless`, `fa9f1157` | with a moon: clear shadows of houses | without one: grey and flat, no lamp in view, no lit window | OT3-1245 |
| **Guild of Mages** | **s2005 `mages`, `65b8c54f`, high and low** | in order; low looks the same as high | near walls blurred | grain, on for mid and high |
| **Guild of Fighters, South Wall, Caius's house** | none (Caius: 1 December). Computed, but two of three cameras hung under the ceiling and show nothing useful | South Wall: cool blue light as in the files | - | `roomshape` changes nothing: these rooms are above its limit |
| **First rain or storm** | WebGPU: 30 November. Newer ones are WebGL2 and show no world (OT3-2909, mended for the noon build) | dark, wet, readable | white rings round everything in the creek (old build) | `rainlite` on low is about speed |

**Mended since these pictures, not yet seen:** white rim on the creek, turquoise creek, pink wood, stripes on walls, moons too small, the empty inventory figure, dry ground on arrival in rain.

## 2. The weather nobody looked at

**The Bitter Coast is cloudy in 60 of 100 rolls of the weather**, clear in 10, fog, rain and thunder 10 each. The opening script sets that region to cloudy before the first step (read from the game's files; online the script's weather belongs to the character, read, not seen). West Gash, where Balmora lies, is cloudy in 30, clear in 15.

Every picture pair so far was taken in clear weather, apart from the ones about rain, fog and snow. What differs in cloudy weather (read from the weather table): the fog is cream-white (245,235,224) and not pale blue (206,227,255); the sky is paler; the wind is twice as strong. **Sunlight, ambient light and the distance of the fog are nearly the same.**

**Could the answer be different in cloudy weather?**

| question | different? | why |
|---|---|---|
| **5b** haze that begins earlier, low (`lowfog`) | **yes, this is the one** | the wall is whiter, so there is more to win. But the haze is cream-coloured and starts at 3,277 units, so it may lie over the village like milk. Judge it by the new pair `lowfog-cloudy` (step `lowfog`, tonight; `8fd8d9084`) |
| **5c** dark rooms keep their shape (`roomshape`) | no | rooms have no weather |
| **5d** lava lights the rock (`lavalight`) | no | rooms only |
| **5e** torch in the hand (`peoplecap`) | no | the switch acts on lamps indoors |
| **5f** wind (`wind`) | hardly | plants swing 1.7 times as far as in the clear film and 0.6 times as far as in the storm film. Both ends are filmed: if both please, cloudy does too. It is the motion a newcomer sees most. In fog nothing moves |
| 2 stronger colours (`daycolour`) | **perhaps, on mid and high** | there is less colour to win (haze 7 to 9% strong, clear 16 to 19%), and the picture is dimmed less, so the white haze gets brighter: about 226 to 238 of 255 (computed). Low: the haze does not change |
| 1 short shadows, 4 sunlight on low | no | the sun is as strong as in clear weather |
| 3 people's shadows indoors, 5 rain rings | no | indoors; rain only |

**Seen since (18:47 UTC, `cloudyday`, high and medium): it works in cloudy weather too, a yes.** Before that: `daycolour` has no cloudy pair. I would still say yes to it if the clear pair pleases: the change is small and goes the same way. If one more picture is wanted: `docks-noon` once in cloudy weather.

**Corrected:** the strongest picture of the white wall (s2189, low) was itself taken with the sky about six tenths of the way to cloudy (measured from its colours). So that wall is what most newcomers on low see, not a rare case.

**The hour.** The world has one clock for everybody, a day lasts 48 minutes, and the opening does not set the hour. So about four in ten newcomers step off the ship in the dark (computed from the clock, not checked against the live log). Night pictures matter as much as noon.

## 3. What a newcomer notices first

1. **Low: the world ends in white** a short walk away (seen).
2. **Nothing moves** except people and water: trees and reeds stand like photographs (seen in every still pair, read in the code).
3. **Leaves cut out with scissors**, every tier (seen).
4. **Pale sky and moss by day** (measured against the imitated original).
5. **Night: a dark village without one lit window** (seen, high).
6. **Low: water like a blue sheet with a hard edge** (seen).
7. **Low: nothing stands on the ground**, no shadows of houses (seen). Not free.
8. **Blurred ground and walls at arm's length** (seen).
9. **Caves and tombs evenly grey** (seen in the cave, computed in the tomb).
10. **The ship is not mirrored** in the harbour (seen).

The order is my judgement.

## 4. Pictures that are missing

| what | who could take it | when |
|---|---|---|
| Ship, deck, dock, yard, office, captain | s2165, high and low | **taken 24 December, 07:07 UTC**, on `65b8c54f`; red only because a dark wooden room has few colours. The look of the release is only in the final build |
| Character creation | s1011 | 13:30 today |
| Cloudy weather | step `lowfog`, one pair on low; `together`, low | 19:20 and this afternoon. **Mid and high: none**, see below |
| Night on low | step `lowmoon` | this evening |
| Night on mid | nothing booked | |
| Rain, storm on high and mid | s2198, `storm-out`: out of a cave into rain, high only (low gets an ash storm) | tonight, near the end of the list. **Mid: none** |
| Balmora from the strider port, by day | step `smaa`, `edge-roofs`, high | today |
| The road by day | low: `together` (open hills north of the village). **Mid and high: none**, see below | |
| Andrano's tomb | nothing booked. `tomb-hall` and `tomb-stair` in step `light` are two other tombs lit much the same way | |
| Guild of Fighters, South Wall, Caius | nothing booked | |

**Do the four without a booking matter? (pass 347)**

| gap | does it matter | what it would cost |
|---|---|---|
| **Cloudy weather on high** | **yes, the one worth booking.** Six newcomers in ten arrive in it, and the haze that is new for mid and high is whitest there (226 to 238 of 255 with stronger colours, computed). Nobody has seen it, and "stronger colours" gets its answer from clear pairs only | about 9 minutes of the card (as `together` on low, an estimate) |
| **The road by day on mid** | a little: mid is high with a shorter view, and it was seen at the dock, in the street and in Balmora | comes with the same run: 9 minutes more |
| **Andrano's tomb** | no. `tomb-hall` and `tomb-stair` are lit much the same way | - |
| **Guild of Fighters** | no. The Guild of Mages is seen, and none of the open switches changes this room (computed) | - |

For the first two a draft is ready (`ot3-1065-s2009-cloudyday.diff` in `~/opentes3-work/gfx-diffs-combined/`, scenario only; its plan was printed, it has not run): `MEASURE_ON=1 OUTDOOR_TIERS=high,mid OUTDOOR_LOOKS=cloudyday SCENARIOS="s2009"`. Its "before" side is the release as it is; its "after" side adds wind and stronger colours. If time is short, high alone.

## 5. The five changes that would do most

| # | change | tiers | cost a frame | risk | when |
|---|---|---|---|---|---|
| 1 | **Haze that begins earlier** (`?lowfog=1`, OT3-2742) | low | 0: a few additions (read) | milky in cloudy weather; near walls in Balmora washed out | **Seen at 18:39 UTC: not for Christmas.** The village turns milky under clouds. January, starting no nearer than 3,072 units |
| 2 | **Wind in the plants** (`?wind=1`, OT3-1253) | all | graphics 0.1 to 0.15 ms on mid and high (estimate); low is timed today | rubber trees; whether shadows swing along is not in the film | **Christmas.** One line of the page after a yes to the films, about 16:50 |
| 3 | **Stronger colours by day** (`?daycolour=1`, OT3-2529) | all | 0 or less (read) | pale walls and white haze glare a little more on mid and high | **Christmas.** One line of the page after a yes, about 15:10 |
| 4 | **Lit windows at night** (OT3-1245) | all | a few operations on panes, at most 52 small draws (computed) | wrong panes glow; day must stay as it is | **After Christmas**, step 2 of the new engine. The list and the rules exist, nothing is built. A way on today's engine exists, but Balmora's amber panes stay dark in it ([`towns-at-night.md`](towns-at-night.md), section 3) |
| 5 | **A soft shoreline with foam on low** (`?shore=1&foam=1`, OT3-2067, OT3-1147) | low | graphics 0.6 ms with half a picture of water (computed) | never seen on low; never timed on a small laptop | **After Christmas.** The code is in the build; it needs one pair of s2009 `shore` on low, about 15 minutes, and today's list is full |

**1 to 3 need no new build**, only the maintainer's yes and a line of the page by 08:00 UTC on 24 December. Each can be turned off on the server without a build.

**The three together: seen as stills on 23 December, 18:20 UTC, and they look like one picture** (`65b8c54f`, WebGPU, low, noon, hills north of Seyda Neen; `together-low-together-*` in `pictures/rainlite/outdoor-looks/`). From the films I have single frames, not the motion.

- **Better, clear and cloudy.** Without them the far rocks stand as dark cut-outs and the ones behind are pale ghosts, with nothing between. With them trees, rocks and hills fade step by step, and the land has depth. The haze is far enough away not to lie over the near ground as milk, cloudy weather included. This is open country, not the village street.
- **It is a strong change, not a hint.** Measured in cloudy weather, red, green, blue: the far rock goes from (64,61,58) to (159,152,144), the hill on the right from (55,51,43) to (151,143,133), the far trunk only from (36,32,19) to (55,50,37), the near ground from (81,74,47) to (81,72,42).
- **Moss a little greener;** nothing glares. No plant is torn or lifted off the ground.
- **The wind is gentle.** In frames a second apart the crowns and grass move by a few pixels; roots, trunks and ground stay, and nothing tears. Measured as the mean change between frames a quarter of a second apart (0 to 255): near crown 1.0 without and 3.3 with the wind in clear weather, 1.8 and 4.5 in cloudy; ground 0.3 to 0.4 in all four (the film's own noise). Whether it looks natural in motion must be judged in the film.
- **What one may stumble over:** a tree at middle distance, right of the centre, looks half see-through. By eye that is the haze and not a hole: haze is paler than the blue sky behind the crown, so the crown pales, while the crown of a nearer tree in front of it stays dark (seen enlarged: two trees, and the holes between the leaves are the same). In cloudy weather it shows less. The pale rim round the farthest dome has the same reason and is there without the switches too. The haze has one colour, and only the last tenth of the view melts into the sky (read). No reason for a no.
- **Frame time:** 17.9 before and 16.1 ms after in clear weather, 19.7 and 15.1 in cloudy (one run on a busy desktop). Read it as "no cost seen", not as a gain: nothing in the three saves work.

Before the pictures, by reading and computing:

- **Can they disturb each other? Not expected.** Haze is mixed in while the scene is drawn, the colour change comes after it, the wind only moves plants by a few units (read). With early haze the end of the zone where plants sway (4,500 to 6,500 units) lies in the haze, which hides it.
- **Computed on low:** the colours of far land with all three differ from haze alone by at most 5 of 255, and by 7 in the red of the farthest, clear haze. So the colours do not undo what the haze wins.
- **One thing was found on the way:** the list of WebGPU pipelines that a first visit gets ready was recorded without wind, so trees would have come a few frames late after a yes. Mended in the recording, `e7fd9be4b` (OT3-1253); not run yet.

**Close behind, and also free:** `?peoplecap=1` (a newcomer with a torch in the first cave has a burnt-out hand otherwise) and `?roomshape=1`. **`roomshape` does less for the first hour than I thought:** computed, it does nothing on the ship and in Balmora's guilds, next to nothing in the office and the first cave, and a little in the first tomb. Its gain is in tombs and ruins later on.

**Not in the five:** softer leaves (OT3-1126) are third on the list of what one notices, but cost 53 to 60 draws a tree. They belong to the new engine.

## 6. How the computed rooms were made

The drawing program of `~/opentes3-work/b9-interiors/`, script `~/opentes3-work/gfx345/rooms.sh`, sheets `c-ship.png`, `c-cave.png`, `c-balmora.png` there. The pictures come from the game's files: never commit them. The first cave is drawn at 3.7 times and the first tomb at 3.9 times the original's average light: that is our minimum of light for dark rooms, decided long ago.
