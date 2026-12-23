# 2076: under water the creek of Seyda Neen was rust-brown and the northern seas mauve, and a dive was dark at most hours

- **Where:** engine, `openmw/apps/openmw/mwrender/waterlook.hpp` (`regionTint`, `underwaterLightScale`) and its caller `RenderingManager::updateWaterLook`.
  **Ticket:** OT3-3301. **Status:** the colour is fixed, unbaked (engine rebuild, no shader); the light is open.
- **Who:** everybody who dives out of doors, on every tier and both renderers (both get the colour the engine works out). The live build has both faults.
  **Severity:** medium: the creek is the first water a new player meets.
- **What the original does:** one colour under water, 85 % its own and 15 % the weather's fog. Clear noon: (41, 60, 70).
- **The colour:** the web tints it by the place, each channel by "this water's deep colour / the clear coast's". The clear coast has next to no red (0.02), so the creek's 0.07 made
  red twice as strong, green 0.8 and blue 0.35. The tint's red is now never stronger than its green.
- **The light:** the web lets the light under water follow the sun, but took the sun's glare for it: full at 13:00 alone, falling to nothing at 6 and 20, and nothing at all in rain,
  storm, overcast, ash, blight and snow. So a dive at nine had 0.43 of the light, and one in the rain at noon 0.3, the same as at night.

Clear and rain, worked out from the engine's header and the weather's keys (red, green, blue of 255):

| water | hour, weather | before | colour mended | the original |
|---|---|---|---|---|
| Seyda Neen's creek | 13, clear | 82, 48, 24 | 33, 48, 24 | 41, 60, 70 |
| | 9, clear | 35, 20, 10 | 14, 20, 10 | 41, 60, 70 |
| | 13, rain | 17, 10, 5 | 7, 10, 5 | 28, 44, 50 |
| Sheogorad, West Gash | 13, clear | 41, 36, 48 | 25, 36, 48 | 41, 60, 70 |
| Solstheim | 13, clear | 41, 30, 43 | 21, 30, 43 | 41, 60, 70 |
| the clear coast | 13, clear | 41, 60, 70 | 41, 60, 70 | 41, 60, 70 |

- **Proof:** `server/test/waterlook.test.ts`, red before: every water, also half way between coast and creek, in all ten weathers at every half hour: never redder than the original and never
  brighter in any channel. A count on the retail land by the graphics notes: all 767 water points deeper than 64 units within 4,096 units of Seyda Neen's dock had more
  red than green. The colour was never seen in a picture.
- **From above nothing changes:** the surface is drawn from the water's deep colour itself; the tint is used for the diver's fog and for what the surface mirrors from below.
- **Flooded caves** get less red too (1.5 to 0.4 of the original's). Their green (0.4) and blue (0.35) are as they were. Whether a cave should be darker than the original at all is a question of looks, left open.
