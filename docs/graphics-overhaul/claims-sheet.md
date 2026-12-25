# What we may claim about the picture (pass 348)

OT3-1065, notes only, 2026-12-23, 15:10 UTC. For the maintainer's comparison with the original. It rests on builds up to `1152f3dc` (22 and 23 December) and, **since 17:50 UTC, on the first pictures of the release candidate `65b8c54f`** (s2005, WebGPU, high and low; section 6). Mid has not been photographed there.

**In short**

- **Eight things may be claimed** (table 1): each has a picture I looked at, or a measured number. Three of them can be seen on the low setting.
- **Costs of single looks are all estimates.** Measured are only whole frames, the effects after the scene, and friends far away.
- **The original still looks better in three points** (section 3). Better to know them before somebody else finds them. What each would cost: [`original-still-better.md`](original-still-better.md).
- **About fifteen more changes are in the build without a picture** (section 4). Say nothing about them until there is one.

"The original" in our pictures is **our engine imitating it**, not the original program: 7,168 units of view, plain water, no shadows. Only the comparison on the maintainer's own screen settles anything.

## 1. May be claimed

"Card" = only with a separate graphics card (Apple computers count as one). "All mid and high" includes graphics built into the processor.

| # | what | who has it | picture or number | cost a frame | in words for players |
|---|---|---|---|---|---|
| 1 | **Leaves, people and clothes in the shade are no longer black** | everybody | seen: s2205, s2003 and s2189 on `60271e3a`, low and high | 0, estimated | "Trees have green leaves again." |
| 2 | **The view reaches farther** | high, card | seen: Balmora and the pier, s2145. On high there are hills behind the town and trees across the bay; the imitation has only sky there. Mid shows part of them | 1 to 2 ms, estimated | "On a fast graphics card you see the hills behind Balmora and the trees across the bay." |
| 3 | **Haze instead of a white wall** | all mid and high | seen: s2145, `town` and `water`. Measured: the slope behind the first house 82, 84, 83 of 255; imitation 139, 151, 164 | 0.05 to 0.1 ms, estimated | "The land fades into haze, bit by bit." |
| 4 | **Metal shines in lamplight** | mid and high, card | seen: the cup and the jug on Arrille's counter, s2145 `room`: clear lights on them on mid and high, dull on low and in the imitation | 1 to 2 ms for all materials, estimated | "Cups and jugs catch the candlelight." |
| 5 | **Candles have a soft glow** | mid and high, card; WebGPU only | seen, same picture. Measured beside the candles: 37 to 41 of 255, low 16 to 25, imitation 11 to 20 | about half of the effects after the scene before its mend (by count of reads), 0.4 to 0.7 ms less now; estimated | "A candle has a soft glow around it." |
| 6 | **Moonlight that casts shadows, even dark without a moon** | all mid and high | seen: s2005, `docks-moon` and `balmora-moonless`, before and after | none or less, estimated | "By night, shadows fall away from the moon." |
| 7 | **The sea follows the wind** | everybody; small on low | **seen on high and medium** (step `roughsea`, `65b8c54f`, 18:55 UTC): ash storm, clear and larger waves out to the horizon; thunderstorm, hardly a difference in a still, so do not name it | about 0, estimated | "In an ash storm the sea gets rough." |
| 8 | **Friends far away can be seen on low** | low: 8 of them (mid 24, high 256) | measured: s2189 at 4,600 units, 80 picture points change with the friend and 5 without | **measured: 4.8 ms for eight** (34.5 to 39.3, one run each, busy machine) | "Also on a weak computer you see your friends across the bay." |

**True, but only with a number, and hard to show:** in dark halls the picture gets brighter after a moment, as eyes do (mid and high, card, WebGPU). Measured in Vivec's Arena, 1.32 to 1.36 times as bright as on WebGL2, which lacks it.

**Costs that were measured** (Arc A750, 1920x1080, WebGPU, before the glow's mend): a whole frame on high 4.2 to 7.6 ms, of it 1.9 to 2.1 ms effects after the scene; on low 0.12 ms for those. Mid was never measured. Do not promise a frame rate.

## 2. True against the original, but not new

Already live, so no Christmas news, though it is what one sees first beside the original: shadows of the sun, water with waves, and brighter rooms (wares on Arrille's shelves are about twice as bright: 40, 26, 9 against 21, 12, 3). All seen and measured in s2145.

## 3. Where the original still looks better

| what | who sees it | known since |
|---|---|---|
| **Paler colours.** The ground's colour is 0.44 strong in the original, 0.37 in ours; the sky 0.40 against 0.35 | everybody | measured, 22 December; since the yes of 23 December `daycolour` is on for everybody: ground 0.47, sky 0.37 |
| **Leaves like punched sheet metal**, with hard edges. The original has soft, fine twigs | everybody, near trees | seen; a soft rim comes after Christmas |
| ~~Candle flames pinkish white~~ **Mended and seen** on `65b8c54f`: golden, 254, 215, 85 (it was 254, 222, 206; low 255, 255, 95; original 255, 255, 99) | - | a little more orange than on low, no pink left (OT3-2898) |
| **The shadow under the bridge of Seyda Neen looks very dark** beside the sunny bank | mid, high | seen. Corrected in pass 349: 24, 24, 21 on `60271e3a`, about as bright as that ground in the original (23, 21, 10); it was darker only in the build of 22 December |

Two traps in the comparison itself. **Water:** the creek changed twice since these pictures, so do not judge its colour from them. **Rain on WebGL2:** a build up to `60271e3a` shows no land at all (OT3-2909, mended since).

## 4. Not to be claimed yet

| what | what would carry it |
|---|---|
| Colour of the creek and harbour | seen on high, `65b8c54f`, by day: grey-green harbour, creek murky with its banks showing through. Mid is missing |
| Larger moons; more and smaller stars | a clear night with a moon in view; the stars are in the pictures, but nobody has set them beside the old sky |
| Light on the bottom, foam in a storm, the view under water | light on the bottom was seen once (s2003 `webgpu-world`, `60271e3a`), in the turquoise creek that has since become murky again: a new picture of a shore in sun; then one in a storm and one from below |
| Soft shade in corners | **judged, not to be claimed:** with and without it the same in three places, high and mid (the runs of 24 December; the room 1 to 2 of 255 brighter without). **Shadows at feet and posts: judged, not to be claimed.** With and without look the same in two places on dry ground (0.1% of the picture changes) |
| Smoother edges, calmer relief | a pair. **Fine grain: judged, not to be claimed.** Arrille's wall gets a fine tooth instead of a blur, but one has to know where to look |
| Sun rays, wet ground in rain | a pose against the low sun; a street in rain |
| People who stretch, look around and dance | s2571, not passed so far |
| Chimney smoke, clearer clouds at the horizon | step `outdoor` |
| Clean ghosts, archers, the figure in the inventory window on WebGPU | s2187, s1011 |

**Seen, but leave it out:** warmer faces and lamps that warm what faces away. Both are in the pictures and nobody will notice them.

**Never say:** anything that is off (`contact`, `ssao`, `wind` on anything but low, `lowfog`, grass, mirrored ships, lit windows, the list in [`release-look.md`](release-look.md) section 3), or that we mended faults which no player ever had.

**The release notes** ([`../RELEASE-NOTES-2026-12-25.md`](../RELEASE-NOTES-2026-12-25.md)) go beyond this in the section "Looks": "twice the view" is half as far again (16,384 to 24,576 units); "light on the bottom, foam at the shore", "sun rays, smooth edges" and "wood, plaster and stone that stay sharp" have no picture; leaves, moonlight and the glow are missing.

## 5. Five places that show it best

The spots of s2145, noon, clear weather, on high. The pictures are in `~/opentes3-work/pictures-for-you/retail-vs-ours/` (`pair-*.png`, `retail-*`, `high-*`, `mid-*`, `low-*`), not in the repository.

1. **Balmora, down the street** from Caius Cosades' door: the hills behind the town (rows 2, 3).
2. **The pier of Seyda Neen**, looking along the ship: the trees across the bay (rows 2, 3).
3. **Arrille's counter:** cup, jug, candles (rows 4, 5; and the pinkish flames).
4. **The pier again at night**, with a moon and then without one (row 6).
5. **A tree of the Bitter Coast from 28 m** (row 1): here the original's leaves are softer than ours.

## 6. The first pictures of the release candidate (`65b8c54f`, 23 December, s2005)

WebGPU, high unless it says low. The run counts as failed because some views were not reached (three tombs and ruins, both lava pools "before") and because of one line about a repaired mesh; the pictures named here are good.
How trees and candles look also depends on the files that go live with the release: look at both once more on the live site.

| row of table 1 | verdict | seen where |
|---|---|---|
| 1 shade no longer black | **holds**, high and low | trees, bridge and a passer-by at Seyda Neen, morning and noon |
| 2 view reaches farther | **holds, with a condition** | trees and hills across the bay, hills behind Balmora. The view was pinned for the pictures. Left alone on this busy machine the game went back to 12,288 to 18,432 units to keep its pace. Say "on a fast computer" |
| 3 haze | **holds** | the same pictures |
| 4 metal | **holds** | cup, jug and the mugs on the shelf shine on high and are dull on low |
| 5 glow of candles | **holds, small** | air left of the candles 46, 30, 11; low 23, 13, 5 |
| 6 moonlight | **holds for a night with a moon** | Balmora at 1:00: hard, clear shadow of a house. The moonless night was not taken |
| 7 sea, 8 friends far away | not in this step | steps `roughsea`, `outdoor` |

**Seen for the first time:** the own figure in the inventory window on WebGPU, whole and of its own race (s1011). A fire shield is orange, no longer yellow-white (OT3-2749); seen again on `65b8c54f` (`light2`) by day on a pier and by night under an arch: a thin orange veil, the figure readable through it, and an area spell with colour in its ball of fire. Small stars; nobody has set them beside the old sky.

**Measured on the test card, a whole frame of graphics time:** high outdoors 4.7 to 5.7 ms, rooms 3.5 to 4.2; low 1.6 to 1.9. `contact`, `daycolour` and `suncap` change it by less than the scatter.

**Looks with a switch, and what their pictures show.** On since the maintainer's yes of 23 December, 19:40 UTC: `daycolour`, `peoplecap` (every setting), `roomshape` (low and high), `suncap` (low, medium, built-in graphics), `rainlite` (low). `wind` on low since the measurement of 22:56 UTC. Off: `lavalight`, `lowfog`, and `wind` on the other settings:

| switch | what the pair shows | advice |
|---|---|---|
| `suncap` (low, medium, built-in graphics) | snow at the Skaal village at noon: 21% of the lower half of the picture burnt to plain white today, on low and on a laptop's settings alike, none with the switch, and the snow has its texture and shadows. Balmora slightly darker, Seyda Neen the same. Medium without HDR: read, no picture. With HDR on it does nothing | **yes** |
| `daycolour` | sky bluer (colour strength 0.32 to 0.37), ground richer (0.41 to 0.47, original 0.44), pale stone does not glare. The room gets 8% darker | **yes** |
| `peoplecap` | the torch in the hand shows its wood and flames instead of one pale yellow patch. The wall beside it was a fifth darker, partly flicker | **yes** |
| `indoorshadow=0` (low) | no difference to be seen in two rooms; 0.1 ms of graphics time | yes, for what it saves |
| `roomshape` (low, step `lowrooms`, two tombs) | the wall towards the light is a little brighter and warmer, the other side and the ceiling 13 to 18% darker, and the edge between them shows. Middle brightness 35 to 31 and 33 to 30 of 255, brightest twentieth 50 to 56 and 47 to 54. Graphics time the same (1.0 and 1.1 ms) | **yes, mildly;** the dark side loses some of its stone. A matter of taste; a second look at the same pictures came out against it on low. |
| `roomshape` (high, step `light2`, the same two tombs and a Dwemer hall, `65b8c54f`) | tombs: the wall towards the light 21 to 27% brighter and warmer, the ceiling and the other side 20 to 24% darker; the corner between them, hard to find today, can be followed to the door. Middle brightness 35 to 31 and 33 to 30, the same as on low. Dwemer hall: hardly a difference. Graphics time the same (2.4, 2.7, 3.4 ms) | **yes on high.** The dark side is still readable |
| `lavalight` (low, the same step) | Subdun: rock 1 to 4 steps redder, hard to see. Assemanu: 11 to 25 steps redder where the picture is clean, but somebody is fighting in it (a red flash, a bolt), so it proves nothing | **leave it off**  |
| `lavalight` (high, step `light2`) | Subdun: no difference (less than 2 steps). Assemanu: the bot was hit again in the second picture, red flash over all of it, so again no proof. Graphics time +0.1 to 0.2 ms | **leave it off.** Assemanu needs a bot nobody can hit |
| `rainlite` (low, step `rainlite`, s2009, `65b8c54f`) | sea in rain from the shore and out to sea: about half the rings, the same waves, still a rained-on sea; no grid. Graphics time of the scene 1.57 to 1.28 and 1.02 to 0.89 ms on the test card | **yes** |
| `wind` (low, the same step) | three stills 0.7 s apart in clear weather and in a thunderstorm: leaves, shrubs and reeds move (6 to 7% of the picture in clear weather, 0.2% without), trunks, rocks, mushrooms and houses stand still. Graphics time the same. The frames were longer with it (23.2 to 24.7 and 22.6 to 28.6 ms) at the same amount of work, so I put that down to the busy machine. The films were not played. **Measured again on a quiet machine** (22:56 to 23:02 UTC, `65b8c54f`, WebGPU, the paddy in a thunderstorm, off, on, on, off): engine 16.85, 16.03, 16.05, 15.60 ms a frame, so 0.82 ms faster in one pair and 0.45 ms slower in the other; the limit was more than 1 ms slower in both. 520 draws each, 2.03 to 2.05 ms of graphics time. The two runs without wind differ by 1.25 ms, so a cost of a few tenths would not be seen. The test card is far faster than a small laptop's; no such laptop was measured | **yes, on for low** |
| `lowfog` with `daycolour` (low, the same step, clear and cloudy) | the hills no longer stand dark in front of a white wall, they pale step by step (right hill 81, 82, 78 to 116, 124, 130; cloudy 87, 83, 73 to 135, 131, 120). The ground close by stays as strong. Trees at middle distance are paler too. No time lost | **yes** |
| `lowfog` alone (low, step `lowfog`, six pairs, 18:39 UTC) | clear weather: the hill behind the street gets depth (41 to 148 of 255), near walls unchanged; rain: only the hill; thick fog alike. **Cloudy, the commonest weather there: the village across the water turns milky (46 to 123)** and big trees stand half in haze. With the view halved to 4,096 units it would start at 1,638 (computed) | **no for Christmas** (this replaces the yes above for `lowfog`; the judge of the pictures says the same). January: never nearer than 3,072 units, new pairs at 8,192 and 4,096 |
| `daycolour` in cloudy weather (high and medium, step `cloudyday`, 18:47 UTC) | the same small change as in clear weather: sky 118, 123, 126 to 124, 130, 134, ground 78, 71, 47 to 83, 75, 45; the white haze does not glare; high and medium alike | **yes** |

**The sheet against the original** (step `retail`, s2145, `65b8c54f`, WebGPU, five places on low, medium, high and in the imitation of the original): candle glow and shining metal **hold on medium and high**, haze too; on high the hills behind Balmora and the trees across the bay are there, on medium part of them. No black or missing mesh in the twenty. It has no dark hall, so eyes that adapt stay without a picture.

**Snow** (step `snow2`, `65b8c54f`, high, WebGPU): **grey clouds, no magenta: may be claimed.** The blizzard in the Moesring Mountains is a proper white-out, near slopes clear and the rest gone. **Say nothing about falling snow:** hardly a flake is to be seen, in the blizzard or at Skaal, and the WebGL 2 pictures of a blizzard are alike. Probably the fade before the eye that was made for ash (read, not proven; OT3-2838, after Christmas; the live build has it too).

**Shadow edges while the sun moves** (step `shadowedge`, s2226, `65b8c54f`, high, 18:59 UTC): the run says 0.00%, but it was blind, because the shadow there is only 7 to 11 of 255 darker. Followed by hand near 16:00, the edge jumps back 2 to 5 picture points, as in finding 2162, whose mend this build does not have. Faint in this view. **Never say that shadow edges stand still** before the final build has been measured.

**Smooth edges** (step `smaa`, s2009, `65b8c54f`, high, WebGPU, 19:32 to 19:38 UTC): roofs, trees, fence, leaves and night compared at four and five times their size. Leaves against the sky have the same stairs with and without; 0.5 to 1.4% of the points differ by more than 8 of 255, part of that people who walked. Nothing is worse. **No claim: nobody can see it.** The sixth pair (hair) is void: the second picture is under water. Its first picture shows a jagged black band across the street of Seyda Neen, with `smaa` off, so that pass is not its cause.

The step `rainlite` is marked FAIL by its own checks only: the camera stood 15 units beside its mark, and an empty sea has too few colours for the rule "is this a scene".

**Bad weather on WebGL 2** (step `weather2`, s2205, `65b8c54f`, 18:24 UTC): rain, thunder, ash and blizzard on low and on high. **The land, houses, trees and water are there in all eight pictures.** The line "bad weather on the older graphics system no longer hides the whole land" holds. The step is marked FAIL on high only because it asks for the shape of the clear picture, and there the clear one has hard sun shadows that no bad weather has.

**Wet ground, seen for the first time** (the same pictures, high): in rain the ground turns darker and greyer, and where a slope is seen at a flat angle, along its edge, it goes pale grey (104, 104, 100 beside 57, 56, 52) and its texture fades. **That is the wet ground mirroring the fog's colour, not the haze** (OT3-1216, 1208; read and computed). In rain all ground that faces up gets the roughness of a wet stone, 0.15, and mirrors 55% of the horizon at 3 degrees, 22% at 12 and 4% at 45. The mirroring is on high only; medium gets the darker ground and the sun's and lamps' highlights, low and built-in graphics nothing. In a blizzard no rain falls; the pale land there is mostly the thick fog, with what is left of the wetness from the thunderstorm before it (drying takes 3 minutes).

It works as built. A grassy hill looks a little like frost, because grass and earth mirror like paving. For January: a rougher wet value for the class `terrain`. WebGPU uses the same shader source, so it should look the same (read; no picture of rain on high there yet).

**Four refused draws at the start on high** (`Mismatch between texture format and sampler type`): finding 1682, the first frames of ambient occlusion and contact shadows. Mended in `8eea80528` (OT3-3276), which `65b8c54f` does not have; not yet run in the game. While each weather was judged, no draw was refused.

**Laptop settings and medium** (step `midnote`, s2005, `65b8c54f`, WebGPU on the Arc card, 18:32 UTC):

| what | seen | advice |
|---|---|---|
| laptop settings: Balmora at noon, 16:00 and 1:00, the hill over Seyda Neen, a tomb | in order, nothing missing | - |
| moonlight that casts shadows | clear on both: a house throws its shadow over the street, a person has one on medium. The shade is very dark (8 of 255 on medium, 21 without the shadow) | yes |
| haze, medium (hill at 8:00, with and without) | faint: the trees get a little paler and softer; one sees it side by side, hardly alone | yes, but do not promise much |
| haze, laptop settings | the far hills of Balmora fade into it; no pair without it | as medium |
| shadow reach 3,072 instead of 4,096 (OT3-3353), laptop settings, three views | near edges about 30% steeper (16 against 12 levels over 3 pixels at one wall), just visible enlarged. Further off the shade of a house on the street is weaker (112 against 99 of 255). No line where shadows end, none plainly missing | **not taken** (another judge: from the strider's landing a house's shadow on the main street is gone; that weighs more than edges one sees only enlarged) |

**The first ten minutes** (s2165, `65b8c54f`, WebGPU, high and low, 9:00, clear, 24 December, 24 pictures): ship, race window, dock, yard, street, office and captain are whole; nothing black, missing or floating. **No new claim:** `daycolour`, `peoplecap`, `suncap`, `roomshape` and low's `wind` were still off in that build. The ship on low is dark (middle brightness 18 to 23 of 255) but still brighter than the original's light (11 to 12, computed), and the ladder can be found.
