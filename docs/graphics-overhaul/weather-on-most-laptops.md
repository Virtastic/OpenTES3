# Weather on most laptops: ten minutes in rain, thunder, ash and blight with friends

OT3-1065, pass 360, 2026-12-23. Notes only; nothing here is built. Code of `d0022303a`; pictures of `65b8c54f` and, where said, of 22 December.

This is about "high with the limits for built-in graphics", which most laptops get ([`what-most-laptops-get.md`](what-most-laptops-get.md)): land to 12,288 units, haze, sun and moon shadows, waves with the wind; no wet ground, no contact shadows, no ambient occlusion, no film curve.

**No picture of these settings in bad weather exists**, none of blight or snow, and none taken while the weather changes. "Seen" below means pictures of low and of full high.

## In short

- **Nothing is broken.** The world is there in every weather (seen on low and high), friends have the same weather, and light and shadows change without a jump (read and computed).
- **Ugliest: storms and rain ignore roofs, and the dust travels with the player.** Both have tickets.
- **Cheapest with a gain: stop drawing where the weather's fog ends** (new, OT3-3384). A third to half of the objects in ash and blight are drawn for nothing, and it removes the flat tree crowns before the clouds.
- **New and small:** when rain turns into thunder, the rain stops halfway and starts again (OT3-3385).

## 1. What happens in ten minutes

The weather is drawn anew every 20 game hours, about 40 minutes. So in ten minutes a player meets a change about one time in four, or on walking into another region. After a rest or a journey the new weather is there at once.

| the change | takes | what goes on (computed, midday) |
|---|---|---|
| clear to rain | 67 s | shadows fade evenly, from about 59% darker than the sunlit ground to nothing at the end. The ground loses a third of its light. The first drops fall at 40 s. The view hardly closes: nine tenths hidden at 11,800 units before, 10,400 after |
| cloudy to thunder | 33 s | the same, twice as fast; drops from 20 s; view 9,200 at the end |
| **clear to ash** | 29 s | dust from 14 s. **The land goes in the second half:** 11,500 units at 11 s, 6,500 at 20 s, 2,200 at the end. A hill at 3,000 units is 36% hidden at 23 s and gone at 29 s |
| cloudy to blight | 25 s | the same, faster, to 1,700 units |
| ash to clear | 67 s | the land comes back in the first 40 s |

**Shadows and haze come and go smoothly.** The shadow fades with the sun before its drawing is switched off, and the haze follows the weather's visibility (read). I found no jump in either.

**With friends:**

- They start the same change within about two seconds (the holder of the region tells it at that rate; read). At the fastest moment of an ash storm one friend may see about 1,500 units farther than the other, for those two seconds (computed). Nobody will notice.
- **Lightning is each player's own:** flash and thunder come at different moments for two friends side by side (OT3-1693, draft, never merged). Gusts of wind are rolled separately too (read).
- Fog hides friend and enemy at the same distance on every tier (OT3-917).

## 2. What is ugly, ranked for January

Cost "e" is estimated, "c" computed. Days are one agent's, without bake and runs, my estimate.

| # | what the player sees | seen? | the mend | cost a frame | needs |
|---|---|---|---|---|---|
| 1 | **In ash and blizzard, tree crowns stand as flat paper shapes before the moving clouds,** and all behind the fog is drawn for nothing | seen, low and high | the picture ends where the weather's fog ends, as under water already (OT3-3384) | **saves** a third to half of the objects (section 3) | half a day, engine bake |
| 2 | **Rain and snow fall through roofs,** porches, bridges and the walkways of Vivec | read; the setting is off on every tier | `weather particle occlusion` on for high, laptops and mid (OT3-1148) | main 0.3 to 1 ms while it rains (e): time it on a laptop first | 1 day, engine and shader bake (WebGPU has no such shader yet) |
| 3 | **Dust and ash fly along with the player:** running does not make them stream past; puffs 400 units wide appear all at once | read | hold them in the world (OT3-1272) and fade them in (OT3-1279). The code for the first exists for blizzards (`?blizzard=1`, off) and wants its yes first | about 0 | 1 day, engine bake |
| 4 | **The rain stops for a moment** when it becomes a thunderstorm | read | one condition (OT3-3385) | 0 | an hour, engine bake |
| 5 | **Rain only within about 4 m.** Hillsides and streets look dry | seen, low and high | far streaks around the player (OT3-1228) | card, not counted | 2 to 3 days, shader bake |
| 6 | **Rain by the sea is the slowest picture a laptop has:** 19 ms of graphics time on an old chip with half a screen of sea (c) | the lighter rings are seen on low | `rainlite` for laptops | saves about 7 ms there (c) | the page, and one more WebGPU water shader |
| 7 | Friends see different lightning | read | OT3-1693 | 0 | page **and simulator** |
| 8 | Ash puffs glow at night | read | OT3-1284 | 0 | hours, engine bake |

**1, 3 and 4 fit into one engine bake without new shaders.** I would take those first, then 2.

**Two matters of taste, not faults:**

- **The view in ash and blight.** Nine tenths are hidden at 2,200 and 1,700 units; in the original at 6,400. Ours is a real storm, but one gets lost in it on the way to Ald'ruhn. `?fogend=40960` shows the thinner way.
- **The dust itself** is about half as thick as the original's (OT3-2838). Decide both together: thicker dust would suit a longer view.

**Already mended, so do not file again:** grey boxes round the raindrops (OT3-2473; they still show in the pictures of 22 December), the missing world on WebGL2 (OT3-2909), puffs that filled the screen and vanished (OT3-1260), the stop at the first rain (OT3-2268, finding 926).

## 3. What a storm draws for nothing (counted)

The fog ends at 2,458 units in ash, 1,966 in blight, 1,180 in a blizzard and 3,441 in fog. The engine still draws to 12,288.

| place | drawn pieces to 12,288 | to the fog's end | triangles, thousands |
|---|---|---|---|
| Ald'ruhn, ash | 516 | 309 | 179 to 82 |
| Maar Gan, ash | 434 | 289 | 203 to 61 |
| Ghostgate, blight | 273 | 145 | 180 to 73 |

Mean of four directions from the middle of each cell, with a model of the engine's paging and medium's object sizes. Heights, land and people are left out, so the numbers are a ceiling for both columns. Nobody has timed the gain.

**How.** `underwaterFarCap` (`mwrender/underwaterfar.hpp`, used in `renderingmanager.cpp` near line 1064, OT3-1340) moves the far plane to the end of the fog under water. Above water it returns 0 today. Given the outdoor fog's end, the last tenth fades into the sky as it does at 12,288 now, so the crowns melt into the clouds.

**Watch for:** steps in the shadows while the plane moves below 4,096 units during a change; the ground seen from a mountain; and it must never act in clear weather, where the fog ends at the view distance.

## 4. Seen, computed, read

- **Seen:** s2205 on low and high (WebGL2) in rain, thunder, ash and blizzard; s2009 on low in rain and thunder (WebGPU); high in thunder and ash (22 December). In ash the crowns are 140, 90, 74 and the clouds behind about 128, 80, 65 of 255.
- **Computed:** the table of section 1, from the weather table and the formulas of fog, haze and shadow, at midday and at 1,300 units height; without dust or people.
- **Counted:** section 3.
- **Read:** everything else. Whether the original also thins its rain between rain and thunder was not checked.

**Pictures that would settle it:** the laptop settings in ash at Ald'ruhn, rain under a porch, and a film of clear turning to ash. None is booked.
