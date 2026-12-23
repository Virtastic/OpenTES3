# 2076: under water the creek of Seyda Neen was rust-brown and the northern seas mauve, and a dive was dark at most hours

- **Where:** engine, `openmw/apps/openmw/mwrender/waterlook.hpp` (`regionTint`, `underwaterLightScale`), its caller `RenderingManager::updateWaterLook`, and `WeatherManager::update`.
  **Ticket:** OT3-3301. **Status:** fixed in two commits, unbaked (engine rebuild, no shader): the colour, then the light, which must not go in without the colour.
- **Who:** everybody who dives out of doors, on every tier and both renderers (both get the colour the engine works out). The live build has both faults.
  **Severity:** medium: the creek is the first water a new player meets.
- **What the original does:** one colour under water, 85 % its own and 15 % the weather's fog. Clear noon: (41, 60, 70).
- **The colour:** the web tints it by the place, each channel by "this water's deep colour / the clear coast's". The clear coast has next to no red (0.02), so the creek's 0.07 made
  red twice as strong, green 0.8 and blue 0.35. The tint's red is now never stronger than its green.
- **The light:** the web lets the light under water follow the sun, but took the sun's glare for it: full at 13:00 alone, falling to nothing at 6 and 20, and nothing at all in rain,
  storm, overcast, ash, blight and snow. So a dive at nine had 0.43 of the light, and one in the rain at noon 0.3, the same as at night. It takes the engine's own share of
  daylight for the hour now (`getSunPercentage`: 0 by night, 1 from 8 to 18) times the sun's height, in every weather: the weather is in the original's colour already.
  The night stays at 0.3. The sun's height alone would not do: by night the moon stands in the sun's place, and a high Masser would have made it day under water.

Worked out from the engine's header and the weather's keys (red, green, blue of 255). A storm is within 3 of rain.

| water | hour | weather | before | colour mended | light too | the original |
|---|---|---|---|---|---|---|
| Seyda Neen's creek | 6 | clear | 13, 8, 4 | 5, 8, 4 | 5, 8, 4 | 22, 35, 39 |
| | 9 | clear | 35, 20, 10 | 14, 20, 10 | 33, 48, 24 | 41, 60, 70 |
| | 13 | clear | 82, 48, 24 | 33, 48, 24 | 33, 48, 24 | 41, 60, 70 |
| | 18 | clear | 28, 13, 6 | 11, 13, 6 | 32, 37, 17 | 47, 55, 58 |
| | 0 | clear | 7, 6, 3 | 3, 6, 3 | 3, 6, 3 | 12, 27, 33 |
| | 9 and 13 | rain | 17, 10, 5 | 7, 10, 5 | 22, 35, 17 | 28, 44, 50 |
| the clear coast | 9 | clear | 18, 26, 30 | 18, 26, 30 | 41, 60, 70 | 41, 60, 70 |
| | 13 | clear | 41, 60, 70 | 41, 60, 70 | 41, 60, 70 | 41, 60, 70 |
| | 9 and 13 | rain | 8, 13, 15 | 8, 13, 15 | 28, 44, 50 | 28, 44, 50 |
| | 18 | rain | 7, 11, 13 | 7, 11, 13 | 19, 32, 37 | 22, 38, 44 |
| Sheogorad, West Gash | 9 | clear | 18, 15, 21 | 11, 15, 21 | 25, 36, 48 | 41, 60, 70 |
| | 13 | clear | 41, 36, 48 | 25, 36, 48 | 25, 36, 48 | 41, 60, 70 |
| | 9 and 13 | rain | 8, 8, 10 | 5, 8, 10 | 17, 26, 34 | 28, 44, 50 |
| Solstheim | 9 | clear | 18, 13, 18 | 9, 13, 18 | 21, 30, 43 | 41, 60, 70 |
| | 13 | clear | 41, 30, 43 | 21, 30, 43 | 21, 30, 43 | 41, 60, 70 |
| | 9 and 13 | rain | 8, 7, 9 | 4, 7, 9 | 14, 22, 31 | 28, 44, 50 |

- **Proof:** `server/test/waterlook.test.ts`, red before: every water, also half way between coast and creek, in all ten weathers at every half hour: never redder than the original and never
  brighter in any channel. The light, every minute of the day with the engine's own function: the night unchanged, the original's from 8:45 to 17:15, no jump, never more than the original's. A count on the retail land by the graphics notes: all 767 water points deeper than 64 units within 4,096 units of Seyda Neen's dock had more
  red than green. The fault was seen (below); the mend not yet.
- **From above nothing changes:** the surface is drawn from the water's deep colour itself; the tint is used for the diver's fog and for what the surface mirrors from below.
- **Flooded caves** get less red too (1.5 to 0.4 of the original's). Their green (0.4) and blue (0.35) are as they were. Whether a cave should be darker than the original at all is a question of looks, left open.

## The five pictures: right or wrong at once

`s2215` with `S2215_BOOTS=dive` (WebGPU, high) was played on 65b8c54f, which has neither commit, and plays again on the final build. The numbers are red, green, blue of 255 **on the
screen**, in the open water at the top right (at 1920 x 993 the box x 1500 to 1900, y 20 to 60; the middle value, so that rain rings do not count). Not the bed: sand is redder than green by right.
They are lighter than the table above because the page dims a clear noon to 0.9 and then lifts dark tones (gamma 1.2).

| picture | without the two commits (measured) | **expected with both** | only the colour | only the light | the original's colour on our screen |
|---|---|---|---|---|---|
| `dive-creek-clear` (swamp water, noon) | 78, 50, 28 | **41, 56, 32** | 36, 50, 28 | 88, 56, 32 | 50, 68, 77 |
| `dive-creek-rain` (noon, rain) | 34, 23, 13 | **34, 49, 27 to 43, 62, 35** | 16, 23, 13 | 91, 62, 35 | 41, 59, 66 |
| `dive-dive-clear` (the harbour, noon) | 63, 58, 60 | **48, 66, 68** | 42, 58, 60 | 72, 66, 68 | 50, 69, 78 |
| `dive-dive-nine` (9:00) | 37, 33, 34 | **49, 67, 69** | 24, 33, 34 | 74, 67, 69 | 51, 70, 80 |
| `dive-dive-rain` (noon, rain) | 20, 21, 22 | **40, 58, 60** | 15, 21, 22 | 53, 58, 60 | 41, 59, 66 |

- **Right:** green is stronger than red in all five; 9:00 is as light as noon; rain is a little darker than noon, not black. The creek is dark green, the harbour blue-green. 5 up or down is nothing.
- **Wrong, the colour:** red as strong as green or stronger in any of the five.
- **Wrong, the light:** green under 50 at 9:00, or under 40 in either rain picture.
- **The harbour stays a little less blue than the original** in these pictures: the water's look takes 3 s to follow the place, and the scenario dives about 4 s after leaving swamp water. A fifth
  of the swamp is still in it. Who swims there sees no such jump. That is also why the harbour looked grey-brown and not blue on the old build.
- **How they were worked out:** the engine's colour, the left-over of the swamp and the page's dimming and lift give the five old pictures back to the number, with the left-over (0.15 to 0.23) and one
  brightness factor per picture fitted to them. The factor is what the page's code says (0.87 to 0.90 in clear noon light, 1.0 in rain), **except in the creek in rain: 1.33, and why is not known.** Hence two
  values there: without that factor and with it.
