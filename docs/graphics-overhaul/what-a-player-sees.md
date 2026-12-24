# What a player sees on low, a laptop, medium and high (Christmas build)

OT3-1065, for the release notes, 2026-12-23. One page: what is **on by default** in each setting, checked by running `play/index.html` of the tip `d1cfb1547` with eleven combinations of graphics name, memory and threads. Nobody has to switch anything on. Not looked at: the live server's own `[fx] off` list, which can take any of these away.
**Seen** = there is a picture of `65b8c54f` that was judged. **No picture** = in the build, but keep it out of the notes. Details and costs: [`release-look.md`](release-look.md), [`claims-sheet.md`](claims-sheet.md).

## Who gets what

| setting | who gets it by itself |
|---|---|
| **Low** | Chrome, Edge: 6 GB of memory or less; anybody with built-in graphics and 4 threads or fewer |
| **Laptop** | built-in graphics (Intel UHD and Iris, Ryzen without a card), 8 GB, more than 4 threads. The page calls it high, but the heavy parts are out |
| **Medium** | rare: Firefox on a machine with fewer than 8 threads and a separate card. Chrome never picks it |
| **High** | a separate graphics card or an Apple computer, 8 GB or more (Firefox: 8 threads or more) |

Firefox with built-in graphics and 5 to 7 threads gets "laptop" too, with shadows to 44 m. A browser that hides the name of the graphics gets high **without** glow and eyes that adapt; if it has no WebGPU either, it sees 16,384 units far and gets no haze, materials or soft shade. Brave hides its graphics card: it gets the view and the shadows of the live build, and no longer low by chance (OT3-3356).

## What is on

| what a player sees | low | laptop | medium | high | proof |
|---|---|---|---|---|---|
| Leaves, faces and clothes in the shade are no longer black | yes | yes | yes | yes | seen |
| Candle flames are golden | yes | yes | yes | yes | seen |
| Land in bad weather, also on the older graphics system (WebGL 2) | yes | yes | yes | yes | seen |
| Snow clouds on Solstheim are grey, not magenta | yes | yes | yes | yes | seen on high |
| Waves grow in an ash storm | hardly | yes | yes | yes | seen on medium and high |
| Moonlight with shadows | - | yes | yes | yes | seen |
| Distant land fades into haze | - | yes | yes | yes | seen |
| Water takes its colour from place and depth | - | yes | yes | yes | seen on medium and high |
| Metal catches the candlelight | - | - | yes | yes | seen on medium and high |
| Candles have a soft glow | - | - | yes, WebGPU only | yes, WebGPU only | seen on medium and high; soft, not bright |
| Eyes get used to dark halls | - | - | yes, WebGPU only | yes, WebGPU only | measured on an older build only; no picture shows it, so **not for the notes** |
| Wet ground in rain | - | - | yes | yes | seen on high, WebGL 2 |
| How far one sees, in units (was 16,384 on high) | 8,192 | **12,288, less than before** | 12,288 | **24,576, more than before** | seen on low, medium and high |
| Shadows of people | 7 m | 58 m | 44 m | 58 m | read |
| Shadows of houses and trees | - | yes, coarser | yes | yes | seen |
| Skies are bluer, moss is greener | yes | yes | yes | yes | seen on low, medium and high |
| Indoors, a torch in the hand glares less | yes | yes | yes | yes | seen on high, round the flame; that the holder's face and hand keep their colour is computed only, **so not for the notes** |
| Tombs and ruins show more of their shape; their dark sides are 13 to 24% darker | yes | yes | - | yes | seen on low and high; no picture from medium, so off there |
| Snow on Solstheim no longer burns to plain white at noon | yes | yes | only without HDR | - | seen on low and on a laptop's settings |
| Fewer drop rings on the sea in rain (it saves time, nobody misses them) | yes | - | - | - | seen |
| No red flash when hit, if the computer asks for reduced motion | yes | yes | yes | yes | read and tested, no picture |
| Trees, shrubs and reeds move in the wind | yes | - | - | - | seen on low, in stills |
| Friends drawn far away, at most | 8 | 24 | 24 | 256 | measured on low |

**In the build, no picture yet, so not for the notes:** larger moons (all), more small stars (all but low), sharper clouds at the horizon, chimney smoke in the light of the hour, light on the bottom, foam in a storm, sun rays (high), people who stretch and look around, clean ghosts, sun on the water in Mournhold.
**Never in the notes:** shadows under feet and posts, fine grain, warmer faces, smoother edges (seen, but nobody notices them); "shadow edges no longer shiver" (s2226 on the final build decides).

## What is off and waits for the maintainer

The maintainer said yes to stronger colours, the torch, the tombs, the snow and the lighter rain on 23 December, 19:40 UTC: they are in the table above. So is the wind on low, after the measurement of 22:56 UTC. Left:

| switch | who would see it | in words for players |
|---|---|---|
| `wind` | laptop, medium, high (it is on for low) | "Leaves and reeds move in the wind." |
| no shadows of people indoors | low | nothing to tell: it only saves time |

**Off since 24 December, for their cost:** short shadows where things touch (`contact`) and soft shade in corners (`ssao`), in the server's config; nobody could see a difference.

**Off and not asked for Christmas:** `lowfog` (judged no), `lavalight`, grass, ships mirrored in the water, lit windows, `shore`, `farlamps`, `farhills`, `todease`, `blizzard`, `watercut`, `animblend`, `lampshadow`.

## One honest line for the notes

"With built-in graphics you see less far than before. It keeps some of these chips from hanging."
