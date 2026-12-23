# What the player sees on Christmas night (pass 347)

OT3-1065, notes only, 2026-12-23, 08:50 UTC. Every visible change between the live build `8093645c` and the tip `e0c9b8be1`. **Taken from the code**: the page's own functions of both versions were run side by side (`omwDeviceTier`, `omwTierGpuCap`, `omwOutdoorLooks`), then the settings it writes, the engine's defaults and `openmw.cfg` were compared. The live server's own `[fx] off` list was not looked at. Pictures of the noon build are still to come.

**In short**

- **Nearly the whole look is new.** On the live build the tables for haze, water, light and materials are all switched off. Nothing of the list below has reached a player yet.
- **Nobody knows what it costs.** Not one new look has a trustworthy frame time. The guesses add up to more than the maintainer's own limit (section 4).
- **Some players will see less far than today:** those with graphics built into the processor (section 2, row 1).
- **Low changes little**, and only for the better, as far as I can see.

## 1. The five a player will notice first

| # | what | who | in words for players | seen in a real build? |
|---|---|---|---|---|
| 1 | **Trees, people and clothes are no longer black in the shade** (OT3-1542) | everybody | "Trees have green leaves again, and faces in the shade can be seen." | **yes**, on low, mid and high |
| 2 | **Water** (OT3-1306, OT3-2066) | mid, high, built-in graphics too | "Water has the colour of its place, you can see the bottom, and the sea grows rough in a storm." | **yes**, creek, harbour and storm. Light on the bottom and the view under water: no |
| 3 | **Haze over the land; on high the view reaches half as far again** (OT3-1186, OT3-1768) | haze: mid, high. View: high with a separate card | "Hills fade into the distance instead of ending in a white wall." | **yes** |
| 4 | **Nights** (OT3-1142, OT3-2068, OT3-2660) | moonlight and stars: mid, high. Larger moons: everybody | "Shadows fall away from the moon, the sky is full of stars, and both moons have the size they have in Morrowind." | moonlight and stars **yes**; the larger moons **no** |
| 5 | **Light and shade** (OT3-1110, OT3-1192, OT3-1107) | mid and high with a separate card | "Corners and the ground under things are softly shaded, bright things glow, and your eyes get used to the dark." | **yes**, as part of the pictures of mid and high; never looked at one by one |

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
| 1 | **The land ends sooner.** High drew 16,384 units on every machine; now built-in graphics get 12,288, and shadows of half the resolution. With four processor threads or fewer they start on **low**: 8,192 units, no shadows of houses, townsfolk only within 43 m | built-in graphics: Intel UHD and Iris, AMD without a card, Snapdragon | read, and the page's functions run | wanted, for speed (OT3-1499, OT3-1837). `?tier=high` or `?igpucap=0` brings the old view back |
| 2 | **Grey over the middle distance.** The haze begins a few houses away, so hills behind the village lose colour. Still clearer than the original | mid, high | seen, measured above | `?volfog=0`, server: `[fx] off volfog` |
| 3 | **Noon slightly dimmer** (the sky at about 0.9). Colours paler than the original's are not new: every tier has them today | mid and high with a separate card | worked out from the code in pass 325 and in OT3-2529 | `?daycolour=1` is built; the maintainer is asked today |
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
| Glow of bright things | - | yes | yes | - | `bloom` | 0.3 to 0.6 ms | yes |
| Soft shade in corners | - | yes | yes | - | `ssao` | 0.6 to 1.5 ms | as part of mid, high |
| Short shadows where things touch | - | yes | yes | - | `contact` | 0.3 to 0.5 ms | not judged: only on wet ground |
| Sun rays | - | - | yes | - | `godrays` | 0.3 to 0.6 ms | no judged picture found |
| Materials that catch the light, wet in rain | - | yes | yes | - | `pbr` | 1 to 2 ms | metal in a room yes, wet no |
| Relief made from the textures | - | half size | yes | - | `gennormals` | card about 0; more passes for ground (counted), 48 to 96 MB | its calmer version (OT3-2511) no |
| Fine grain up close | - | yes | yes | - | `grain` | 0.3 to 0.5 ms (for a built-in chip) | no |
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

**Also visible, not looks:** archers who aim, the dead who lie still, doors that stay open, magic on friends, the figure in the inventory window on WebGPU, the land in bad weather on WebGL2 ([`differs-from-the-original.md`](differs-from-the-original.md)).

**In the build but off, so not to be promised:** `daycolour`, `wind`, `lowfog`, `roomshape`, `lavalight`, `peoplecap`, `suncap`, `rainlite` (answers due today); `shore`, `mirror`, `farlamps`, `farhills`, `todease`, `blizzard`, `watercut`, `animblend`, `lampshadow`, grass.

**Never tell players that these were mended.** They were faults of looks that no player has had yet: the white small map, surf on the creek, the grey veil before the sky, stripes on walls, shade counted twice, grey boxes round raindrops, pink lamps, the turquoise creek, leather that shone like steel.

## 4. What it costs, and the measurement that is missing

The maintainer's limit for **all new looks together** ([`perf-budget.md`](perf-budget.md)): mid 1.0 ms, high 2.0 ms, low nothing. The estimates above add up to about **2.8 to 4.8 ms on mid** and **6 to 10 ms on high**, on a fast desktop card. Such guesses can be far off, some of the time is processor and not graphics, and the savings for the processor that came with the same release (4.5 to 6.9 ms, also an estimate) are not counted. Still: **nothing shows that the limit is kept, and no run is booked that would.** The looks were each ordered by the maintainer, so this is not a reason to stop, but it should be known.

**One run would answer it** (scenario s989, the way the limit is defined; read, not tried). Twice on an idle machine, the second time with everything off:

```
MEASURE_ON=1 MEASURE_RENDERERS=webgpu MEASURE_TIER=mid MEASURE_SCENES="Seyda Neen;Balmora" SCENARIOS="s989"
MEASURE_AB_QUERY="ssao=0&hdr=0&bloom=0&pbr=0&gennormals=0&volfog=0&caustics=0&foam=0&uwcolor=0&contact=0&grain=0&moonlight=0&stars=0&shadowpcf=0"
```

For high add `&godrays=0&smaa=0&distland=0&vd24k=0`. About 30 minutes a tier (from one timed run of 6.8 minutes a boot). It says nothing about small laptops, which get few of these looks, nor about Apple computers, which get all of them.

**If something must go in a hurry:** `[fx] off = ["ssao"]` takes the dearest single one off everywhere, at a server restart and without a build; then `pbr`, then `vd24k`.

## 5. Where the release notes and the code differ

[`../RELEASE-NOTES-2026-12-25.md`](../RELEASE-NOTES-2026-12-25.md) belongs to OT3-2127; these lines should be put right there:

| line | the code says |
|---|---|
| "twice the view" on high | half as far again: 16,384 to 24,576 |
| wood and stone "sharp up close" on medium and high | only with a separate graphics card |
| leather and fur "no longer shine like steel" | nobody ever saw that: materials are off on the live build |
| missing | leaves no longer black (the first thing everybody sees), moonlight, stars, the moons |
| missing | built-in graphics see less far than today |
