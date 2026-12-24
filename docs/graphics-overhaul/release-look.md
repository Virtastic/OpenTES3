# What the player sees on Christmas night (pass 347)

OT3-1065, notes only, 2026-12-23, 08:50 UTC. Every visible change between the live build `8093645c` and the tip `e0c9b8be1`. **Taken from the code**: the page's own functions of both versions were run side by side (`omwDeviceTier`, `omwTierGpuCap`, `omwOutdoorLooks`), then the settings it writes, the engine's defaults and `openmw.cfg` were compared. The live server's own `[fx] off` list was not looked at. Pictures of the noon build are still to come.

**In short**

- **Nearly the whole look is new.** On the live build the tables for haze, water, light and materials are all switched off. Nothing of the list below has reached a player yet.
- **What it costs together has not been measured, but the bound is known** (section 4): a whole frame on high takes 4.2 to 7.6 ms of the test card's time, and the effects after the scene alone nearly fill the maintainer's limit of 2 ms. A run of 16 minutes that settles it is ready.
- **Some players will see less far than today:** those with graphics built into the processor (section 2, row 1).
- **Low changes little**, and only for the better, as far as I can see.

## 1. The five a player will notice first

| # | what | who | in words for players | seen in a real build? |
|---|---|---|---|---|
| 1 | **Trees, people and clothes are no longer black in the shade** (OT3-1542) | everybody | "Trees have green leaves again, and faces in the shade can be seen." | **yes**, on low, mid and high |
| 2 | **Water** (OT3-1306, OT3-2066) | mid, high, built-in graphics too | "Water has the colour of its place, you can see the bottom, and the sea grows rough in a storm." | **yes**, creek, harbour and storm. Light on the bottom and the view under water: no |
| 3 | **Haze over the land; on high the view reaches half as far again** (OT3-1186, OT3-1768) | haze: mid, high. View: high with a separate card | "Hills fade into the distance instead of ending in a white wall." | **yes** |
| 4 | **Nights** (OT3-1142, OT3-2068, OT3-2660) | moonlight and stars: mid, high. Larger moons: everybody | "Shadows fall away from the moon, the sky is full of stars, and both moons have the size they have in Morrowind." | moonlight and stars **yes**; the larger moons **no** |
| 5 | **Light and shade** (OT3-1110, OT3-1192, OT3-1107) | mid and high with a separate card | "Bright things glow, and your eyes get used to the dark." | **yes**, as part of the pictures of mid and high; never looked at one by one |

**Close behind:** people who stretch and look around (OT3-2663, everybody). It may well deserve a place among the five, but its scenario s2571 has not passed yet.

**Before and after, the same street of Seyda Neen at noon** (measured, median of 255). "Old" is a build of 30 November, older than the live one but with the same looks switched off.

| | old | low now | mid and high now | the original, as our engine imitates it |
|---|---|---|---|---|
| ground close by | 57, 49, 34 | 57, 49, 35 | 57, 50, 38 | 40, 33, 22 |
| creek | 53, 60, 65 (blue) | 53, 59, 63 | 60, 69, 56 (green) | 60, 66, 62 |
| slope behind the first house | 47, 43, 29 | 47, 43, 30 | **82, 84, 83** (haze) | 139, 151, 164 |
| stone wall in the shade | 32, 34, 29 | 31, 34, 30 | 26, 28, 25 | 20, 23, 19 |

New pictures: s2145 on `fa9f1157`. The creek has been changed twice since (no surf, murky again) and must be looked at in the noon build.

## 2. What could look worse to somebody

| # | what | who | how sure | the way out |
|---|---|---|---|---|
| 1 | **The land ends sooner.** High drew 16,384 units on every machine; now built-in graphics get 12,288, and shadows of half the resolution. With four processor threads or fewer they start on **low**: 8,192 units, no shadows of houses, townsfolk only within 43 m | built-in graphics: Intel UHD and Iris, AMD without a card, Snapdragon | read, and the page's functions run | 12,288 as approved on 2026-12-10 because of OT3-1499 (a chip that hung); open question to the maintainer, section 6. For one player `?vd=16384` does it; `?tier=high` and `?igpucap=0` also switch on every new look and the large shadows |
| 2 | **Grey over the middle distance.** The haze begins a few houses away, so hills behind the village lose colour. Still clearer than the original | mid, high | seen, measured above | `?volfog=0`, server: `[fx] off volfog` |
| 3 | **Noon slightly dimmer** (the sky at about 0.9). Colours paler than the original's are not new: every tier has them today | mid and high with a separate card | worked out from the code in pass 325 and in OT3-2529 | `daycolour` is on since 23 December (the maintainer): noon is dimmed less and colours keep their strength |
| 4 | **Darker walls close by** in the shade | mid and high with a separate card | measured above | `?ssao=0` |
| 5 | **Green, murky water** where it was blue | mid, high | seen | nearer the original; `?uwcolor=0` |
| 6 | **Pale tops on rocks against a low sun** (OT3-2885) | mid and high with a separate card | seen | `?pbr=0` |
| 7 | **Fewer frames a second** | mid and high with a separate card, Apple computers above all: they count as separate cards and get everything | a guess, section 4 | `?tier=mid`, `?tier=low` |
| 8 | **WebGL2 lacks the glow and the eyes that adapt** (OT3-2730), so dark rooms are up to a third darker there than on WebGPU | players whose browser falls back | measured, s2003 | none before Christmas; no worse than live |

**Unchanged, and still ugly:** leaves with hard edges on every tier, no ship mirrored in the water, no lit windows; on low the white wall and the flat blue water.

## 3. Everything, by tier

"Built-in" = built-in graphics on mid or high. All of it is on by default. Switch: `?name=0` for one page load; the same names work in the server's `[fx] off` list unless marked *. Costs are **estimates a frame**, graphics card if nothing else is said.

| change | low | mid | high | built-in | switch | cost | seen |
|---|---|---|---|---|---|---|---|
| Ambient light on trees, people, clothes | yes | yes | yes | yes | `whitemat`* | 0 | yes |
| Haze | - | yes | yes | yes | `volfog` | 0.05 to 0.1 ms | yes |
| View of 24,576 units (was 16,384) | - | - | yes | **12,288** | `vd24k` | 1 to 2 ms, 100 to 200 MB | yes |
| Sharper distant ground, more far things | - | - | yes | - | `distland` | 0.3 to 0.8 ms, 117 MB (computed) | as part of high |
| Colour of water by depth and place | - | yes | yes | yes | `uwcolor` | with the next two under 0.5 ms | yes; murky creek (OT3-2984) no |
| Light on the bottom | - | yes | yes | yes | `caustics` | - | no |
| Foam at the shore, only in rain and storm | - | yes | yes | yes | `foam` | - | calm creek yes, surf no |
| Waves follow the wind | small | yes | yes | yes | `seastate` | about 0 | yes |
| Under water as in the original | yes | yes | yes | yes | `uwfog`* | 0 | no |
| Moonlight, soft moonless nights | - | yes | yes | yes | `moonlight` | 0 or less | yes |
| Small stars, faint Milky Way | - | yes | yes | yes | `stars` | 0.05 ms | yes |
| Moons of the original's size | yes | yes | yes | yes | none | 0 | no |
| Clouds sharper at the horizon | yes | yes | yes | yes | none | about 0 | no |
| Snow clouds grey, not magenta | yes | yes | yes | yes | none | 0 | no |
| Wide range of light, film curve, eyes that adapt | - | yes | yes | - | `hdr` | 0.2 to 0.5 ms | as part of mid, high |
| Glow of bright things | - | yes | yes | - | `bloom` | about half of all effects after the scene, by count of texture reads; OT3-3167 (merged) should take most of it away | yes |
| Soft shade in corners | - | off in the server's config (`[fx] off`) | off in the server's config (`[fx] off`) | - | `ssao` | with the next one 0.4 to 0.7 ms, measured | yes: no difference to be seen |
| Short shadows where things touch | - | off in the server's config (`[fx] off`) | off in the server's config (`[fx] off`) | - | `contact` | see above | yes: no difference to be seen on dry ground, 0 ms measured |
| Sun rays | - | - | yes | - | `godrays` | 0.3 to 0.6 ms | no judged picture found |
| Materials that catch the light, wet in rain | - | yes | yes | - | `pbr` | 1 to 2 ms | metal in a room yes, wet yes (WebGL 2) |
| Relief made from the textures | - | half size | yes | - | `gennormals` | card about 0; more passes for ground (counted), 48 to 96 MB | its calmer version (OT3-2511) no |
| Fine grain up close | - | yes | yes | - | `grain` | 0.3 to 0.5 ms (for a built-in chip) | yes, hardly visible |
| Smooth edges, better kind | - | - | yes | - | `smaa` | 0.3 ms, 17 MB | no |
| Softer edges of shadows | - | yes | yes | yes | `shadowpcf`* | not found | as part of mid, high |
| Shadows of what stands behind the viewer (OT3-2128) | people only | yes | yes | yes | none | 0 draws more | no |
| Warmer faces and skin | yes | yes | yes | yes | `skin`* | about 0 | yes, hardly visible |
| Lamps warm what faces away | yes | yes | yes | yes | `lampamb` | about 0 | yes, hardly visible |
| Rooms, lamps by day, water indoors as in the original | yes | yes | yes | yes | several* | 0 | rooms yes |
| Chimney smoke in the light of the hour | yes | yes | yes | yes | `plume` | 0 | no |
| Friends seen farther away: 8, 24 or 256 of them | 8 | 24 | 256 | 24 | none | low: **4.8 ms for eight** (measured, busy machine) | yes, low |
| People stretch, look around, dance | yes | yes | yes | yes | `idlegestures` | not known | no |
| Friends at another point of a quest: clean ghosts | yes | yes | yes | yes | `ghosts` | eight near ghosts drawn twice | no |
| Strongholds far away show the own stage | yes | yes | yes | yes | `ownstage` | about 0 | not looked for |
| 34 repaired meshes, spells no brighter than their picture | yes | yes | yes | yes | none | 0 | no |

**Pictures of the release candidate** `65b8c54f` and what each shows: section 6 of [`claims-sheet.md`](claims-sheet.md).

**Also visible, not looks:** archers who aim, the dead who lie still, doors that stay open, magic on friends, the figure in the inventory window on WebGPU, the land in bad weather on WebGL2 ([`differs-from-the-original.md`](differs-from-the-original.md)).

**In the build but off, so not to be promised:** `contact` and `ssao` (the maintainer, 24 December, for their cost: in the server's config), `wind` on anything but low, `lowfog`, `lavalight`; `shore`, `mirror`, `farlamps`, `farhills`, `todease`, `blizzard`, `watercut`, `animblend`, `lampshadow`, grass. **On since the maintainer's yes of 23 December, 19:40 UTC:** `daycolour` and `peoplecap` on every setting, `roomshape` on low and high, `suncap` on low, medium and built-in graphics, `rainlite` on low.

**Never tell players that these were mended.** They were faults of looks that no player has had yet: the white small map, surf on the creek, the grey veil before the sky, stripes on walls, shade counted twice, grey boxes round raindrops, pink lamps, the turquoise creek, leather that shone like steel.

## 4. What it costs (pass 348)

**The limit** for all new looks together ([`perf-budget.md`](perf-budget.md)), in frame time on the test card, an Arc A750: high 2.0 ms, mid 1.0 ms, low nothing.

**The earlier sum here, 2.8 to 4.8 ms on mid and 6 to 10 ms on high, was wrong.** It added estimates that were made for different cards; several were for built-in graphics, which do not even get these looks. And a whole frame, the old parts included, takes less than that sum:

| Arc A750, 1920x1080, WebGPU | graphics time a frame | how known |
|---|---|---|
| high, whole frame, four outdoor views at night | **4.2 to 7.6 ms** | measured on `e737b718`, 22 December, busy machine |
| of it, effects after the scene (soft shade, contact shadows, sun rays, glow, film curve, edges) | **1.9 to 2.1 ms** in quiet windows | measured, same run |
| the same on low | 0.12 ms | measured, two rooms |
| mid | not measured | - |

That build had neither the new edge smoothing nor the fine grain. So on high **the effects after the scene alone use up nearly the whole limit**, before materials, relief and the longer view are counted. Mid runs the same effects without sun rays, so it is probably **over** its 1.0 ms (my estimate: 1.3 to 1.6). With a card like this one no player loses a frame by it: at 60 frames a second there are 16.7 ms. Slower separate cards and Apple computers are where it would be felt.

**What the processor savings give back: not to be set against this.** The 4.5 to 6.9 ms are estimates from profiles of 1 December, never measured, and they are time of the browser's main thread. They help whoever waits for the processor; they do not help a graphics card that is too slow.

**One mend costs no look at all: the glow (OT3-3167, merged as `268a5f0ec` and `0058f774d`, so the figures above are from before it).** Its blur read the texture four times as often as its picture has detail, by count of reads about half of the effects after the scene; now less than a third of that. Largest change in the picture 0.4 of 255 steps (computed, not seen). Expected gain 0.4 to 0.7 ms on mid and high (estimate).

### Measured on 24 December, 00:16 to 00:25 and 01:37 to 01:47 UTC (quiet machine, `65b8c54f`, WebGPU, 1920x1080)

Graphics time that all new looks add to what the live page draws today, in ms a frame (limit: high 2.0, mid 1.0):

| | hill over Seyda Neen | Balmora's street | Mages Guild |
|---|---|---|---|
| high, everything on | 2.12 | 2.27 | 1.61 |
| high without `contact` and `ssao` | 1.62 | 1.76 | 1.24 |
| mid, everything on | 1.70 | 1.82 | 1.48 |
| mid without `contact` and `ssao` | 1.20 | 1.13 | 1.10 |

- **What the two cost together:** 0.4 to 0.7 ms. **What one sees of them:** nothing in these three places (pictures compared, high and mid); the room is 1 to 2 of 255 brighter without them.
- **Frame time (p50), the measure `perf-budget.md` names:** high +4.6, +3.4 and +1.5 ms, without the two +4.2, +2.9 and +1.4: outdoors over its limit either way. The view of 24,576 units makes the processor work about 3 ms longer there (1,272 draws instead of 806 on the hill). Mid +1.8, +1.6 and +0.5, without the two +1.7, +1.4 and +0.6.
- **Not in it:** what the new engine saves against the live one, for both sides ran on the new engine; and the four looks that went on for everybody after `65b8c54f` (single pairs: 0 to 0.1 ms each).

### If it is too dear: what goes first

Least seen for most cost. `[fx] off = ["contact"]` in the server's config takes a look from everybody at a restart, without a build; `?contact=0` for one page load. The milliseconds are **computed**: the measured 1.95 ms shared out by texture reads (`smaa` was not in that build and is scaled the same way).

| order | switch | what the player loses | saves, high | mid |
|---|---|---|---|---|
| done | none: OT3-3167 | nothing | 0.4 to 0.7 | same |
| 1 | `contact` | thin shadows at feet and posts, outdoors; nobody has judged them yet | 0.2 | 0.2 |
| 2 | `godrays` | rays when the sun is in view; no judged picture | 0.2 | not there |
| 3 | `smaa` | back to the plainer edge smoothing | 0.1 | not there |
| 4 | `ssao` | soft shade in corners; walls close by get lighter, as they are live | 0.3 | 0.3 |
| 5 | `pbr` | metal and stone that catch the light, wet ground in rain | not known, the run tells | same |
| 6 | `vd24k` | the view goes back to today's 16,384 units; mostly processor time | not known, the run tells | not there |

**Keep to the end:** `hdr` (the glow and the eyes that adapt go with it), `volfog`, `moonlight`, `stars`: seen by everybody, nearly free. **Low** has nothing dear to switch off.

### The run that measures it

s989 does not fit: it starts a browser for every place, about 7 minutes each. **s2005 does**, with `~/opentes3-work/gfx-diffs-combined/ot3-1065-s2005-what-all-looks-cost.diff` (scenario and test only, no bake; unit tests pass, never run in the game):

```
MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 S2005_LOOKS=all-high,all-mid SCENARIOS=s2005
```

- **Against what:** the release's defaults against the live build's looks, both on the new engine, so the savings are on both sides and only the looks differ. Rain on the ground is off on both sides.
- **Where:** the hill over Seyda Neen with the coast and the sea, Balmora's street, the Mages Guild; noon, fixed camera, no frame limit, 1920x1080.
- **What it prints:** a `COST` line a place and tier: frame p50 and p95, and the graphics time by part (shadows, before the scene, scene, effects, screen), as the median of three windows of five seconds.
- **How long:** about 4 minutes a start, two starts a tier (an estimate): 16 minutes for high and mid, 8 more with `all-low`.
- **What it does not say:** nothing about small laptops, which get few of these looks, or Apple computers, which get all. No time for a single effect; the build reports five parts only.

## 5. Where the release notes and the code differ

[`../RELEASE-NOTES-2026-12-25.md`](../RELEASE-NOTES-2026-12-25.md) belongs to OT3-2127; these lines should be put right there:

| line | the code says |
|---|---|
| "twice the view" on high | half as far again: 16,384 to 24,576 |
| wood and stone "sharp up close" on medium and high | only with a separate graphics card |
| leather and fur "no longer shine like steel" | nobody ever saw that: materials are off on the live build |
| missing | leaves no longer black (the first thing everybody sees), moonlight, stars, the moons |
| missing | built-in graphics see less far than today |

## 6. Shorter view on built-in graphics (pass 348, OT3-3170)

**12,288 as approved on 2026-12-10 because of OT3-1499; question to the maintainer open: back to 16,384 with the smaller shadows kept.** Answer needed by 24 December, 08:00 UTC. It is about high only: mid has 12,288 anyway, and low 8,192.

**For 16,384:** these players lose the coast across the bay of Seyda Neen, which they see today, and haze does not hide that; and nothing shows that they need the shorter view for speed (Iris Xe and Xe-LPG hold 16.7 ms a frame at 16,384, live). **For 12,288:** the same two kinds of chip are the ones that hang in their first frames outdoors, four times live so far, all with the long view and the large shadows; nobody knows which of the two it was, if either, and the release is the first build with both made smaller.

**My recommendation: keep 12,288 for Christmas and ask again in January.** (The first version of this section said the opposite. It knew one hang, not four.)

- **The laptop of OT3-1499** (Intel UHD, gen-12lp, 3 December): high, so 16,384 units of view and two shadow maps of 4,096 (read: the page of that day). First frames 164 ms in the mean, the longest 2,038 ms, the device lost three seconds later.
- **Shadows or view? The log cannot say.** The whole frame goes to the card as one piece, and the time was not split by part. The larger shadow maps mean four times the pixels to clear and fill. The longer view means about 1.8 times the area of land and buildings, all new in those frames; the game shortens the view by itself only after things have settled, so never in time.
- **Three more hangs** on gen-12lp and Xe-LPG from 10 to 22 December, in 43 starts outdoors; none in about 200 on other cards ([`824`](../sp-with-friends/824-gpu-hang-without-a-trail.md)). Cause unknown; in one of them it may have been a fault and not too much work, and then neither limit helps. The page now comes back by itself with lighter graphics, still a black screen at the first step outdoors.
- **When to ask again:** at 3 in 43, about 43 starts outdoors on these chips without a hang would be luck only one time in twenty. The new line `[gpu] at the loss` will also say how long the frame ran.
- **A way to have both, after Christmas** (idea, client Lua): begin at 12,288 and let the game's own view control climb to 16,384 once the first frames are through. The first frames stay small, the coast comes a few seconds later out of the haze.

Fog in percent, computed from the engine's formulas for an eye and land near the shore, clear weather:

| distance, units | 8,192 | 10,240 | 11,264 | 12,288 | 14,000 | 16,384 |
|---|---|---|---|---|---|---|
| live, 16,384 | 0 | 0 | 0 | 0 | 42 | 100 |
| release, 12,288 | 35 | 62 | 82 | **100** | gone | gone |
| release, if 16,384 | 35 | 42 | 46 | 49 | 73 | 100 |

Clouds and overcast are nearly the same. In rain the land ends at 11,059 units either way, in fog, ash and blizzard sooner: no difference there. The coast lies 13,000 to 16,000 units away (`viewdistctl.lua`, OT3-978).

**Tell players?** With 12,288, one line: "Built-in graphics: the view ends a little sooner than before, to keep the game stable." In any case: "Some small laptops now start on the low setting."
