# One hour with the Christmas pictures

> The order of work since pass 357: [`plan-january.md`](plan-january.md).

OT3-1065, pass 330, written 2026-12-22 before the build exists. The verdicts on the pictures of 23 December are in the next section; the rest of the page is as written before. Pictures: WebGPU, high tier unless a row says otherwise.
They lie in `~/opentes3-work/logs/rc-<sha>/pictures/<step>/`; `<sha>` is the new build. **Answers are due on 23 December, 18:00 UTC.** Times are estimates.

**How to look.** Open the page named in the row, look at "before" and "after" at full size (100%, not fitted to the window), and only then at the difference picture:
it shows *where* something changed, never whether it is better. Frame times on these pages come from a desktop card and say nothing about a small laptop.

**If a run is marked FAILED,** read the reason first: many failures are about one view, and the other pictures are still good. A page can also hold rows of an earlier run: go by the date and the build.

## What the pictures of `65b8c54f` showed (23 December, pass 334)

Judged from single pictures at full size, before beside after; motion was not judged. High and WebGPU unless a row says otherwise. Graphics time is of a fast desktop card. The full text with every pair is in
`~/opentes3-work/picture-checklist.md`; the pairs lie in `~/opentes3-work/picture-pairs/`.

| look | seen on | verdict | measured graphics time |
|---|---|---|---|
| `contact` | high | no difference one can see; **off with `ssao` since 24 December** (`[fx] off`) | together 0.4 to 0.7 ms |
| `daycolour` | high, medium, clear and cloudy | a little better: bluer sky, greener ground, no glare | at most +0.3 ms |
| `suncap` | low, a laptop's settings | better: a fifth of the snow picture at Skaal was plain white, now none | none |
| `rainlite` | low | hardly a difference, the sea still looks rained on | 2.18 to 1.90 ms, 1.66 to 1.51 ms |
| `lowfog` | low | **no for Christmas**: a cloudy village turns milky, trees stand half in the haze | |
| `roomshape` | low, high | mixed: walls and steps stand out, the dark side of two tombs is about a fifth darker | none |
| `lavalight` | low, high | hardly a difference, stays off | |
| `peoplecap` | high | less glare round the flame; no picture shows a face or hand beside a torch | at most 0.1 ms |
| `wind` | low | better, no tearing in the stills | equal; on a quiet machine 0.82 ms faster and 0.45 ms slower, within the scatter of 1.25 ms: **on for low** |
| `smaa` | high | no difference one can see, even enlarged; hair not pictured | about +0.2 ms |
| `ghosts` | high, both renderers | better: one clean see-through person by day, in fog and by night; easier to notice | one: none; twenty: 5.8 to 6.6 ms |
| `plume` | high | better: dark blue by night instead of glowing white, dimmer at sunset. A tree's moon shadow cuts steam off with a straight edge | no sure cost |
| shadows to 44 m instead of 58 m (OT3-3353) | a laptop's settings | slightly worse, leave at 58 m | |
| snowfall, blizzard | high, Solstheim | grey clouds, no pink. The blizzard closes at 1,180 units, so a view out from a mountain edge is an even grey: the view, not a fault. Hardly a flake in the blizzard on either renderer | |
| trees in fog (OT3-2495) | high, both renderers | even grey, no dark bands | |

**One fault found, cause open:** a pure black, jagged band across Seyda Neen, from the hip of a walking townsman to the edge of the picture (WebGPU, high, `black-band-seyda-neen.png`). One picture of 1,941 searched with
`~/opentes3-work/bin/find-black-bands.py`; few of them show anybody walking close by.

**Not seen:** `relief`; `ghosts`, `plume` and `smaa` below high; dark rooms on medium; hair up close. **For after the release:** on high, where the page does not know the graphics card or the light curve is off, noon snow can still burn
to white (read, not seen).

## Every open question in one row (pass 343, checked on `46ba4f8fb`)

**All pairs are taken in clear weather, but Seyda Neen is cloudy in 60 of 100 rolls (pass 345).** The answer can differ in cloudy weather for `lowfog` (it has a cloudy pair, `lowfog-cloudy`) and a little for `daycolour` on mid and high (no cloudy pair). For the others it cannot, or hardly: [`first-hour-look.md`](first-hour-look.md), section 2.

The questions themselves, with good and bad signs, are in `~/opentes3-work/picture-checklist.md`; this table only says whether each can be answered. **Every question has its switch in the build and its pair on today's card list.** "Read" = from the code, "computed" = from a model, "estimate" = a guess from similar passes. The pages also print frame times, but those of a fast desktop card.

| question | switch, on today | asked for | pair | cost a frame |
|---|---|---|---|---|
| 1 contact shadows | `contact`, **off** in the server's config since 24 December | mid, high | high, about 15:10 (same shader on mid) | GPU 0.3 ms mid, 0.5 ms high (estimate) |
| 2 stronger colours | `daycolour`, **on** (yes, 23 December) | all | high, about 15:10. **Low: worked out**, below | 0 or less: one power instead of three in a pass that runs anyway (read) |
| 3 no people's shadows indoors | `indoorshadow=0`, shadows on | low | low, about 15:10 | saves 0.2 to 0.4 ms of main thread (estimate) |
| 4 sunlight as in the original | `suncap`, **on** (yes, 23 December) | low, medium, built-in graphics | **seen 19:07 on low and on a laptop's settings, advice yes** | 0: another value in a uniform (read) |
| 5 fewer rings in rain | `rainlite`, **on** (yes, 23 December) | low | **seen 18:15, advice yes** ([`claims-sheet.md`](claims-sheet.md), section 6) | saves 7 ms of GPU with half a screen of sea in rain (computed, UHD 620) |
| 5b earlier haze | `lowfog`, off | low | **own pairs seen, advice no for Christmas**: a cloudy village turns milky ([`claims-sheet.md`](claims-sheet.md), section 6) | 0: a few additions (read) |
| 5c dark rooms keep their shape | `roomshape`, **on** (yes, 23 December) | all | high, about 15:15; **low, about 15:55 (was missing)** | 0: two colours when a room loads (read) |
| 5d lava lights the rock | `lavalight`, off | all | high, about 15:15; **low, about 15:55 (was missing)** | **cost unknown, 47 rooms**: a few more light sums in them, nothing anywhere else (read); the low pair prints a frame time |
| 5e torch in the hand | `peoplecap`, **on** (yes, 23 December) | all | high, about 15:15; low only computed: half of the holder's skin is burnt out there as well | 0: one shared uniform (read) |
| 5f wind | `wind`, **on for low** (23 December), off elsewhere | all | **stills seen 18:15 on low, advice yes**; films not played | GPU 0.1 to 0.15 ms on mid and high (estimate); low is timed in the same run |

**Seen on 23 December (`65b8c54f`): in two tombs high came out exactly as bright as low** (middle 35 to 31 and 33 to 30 of 255 on both), so the lift named in the next lines did not show there.

**Why low needed pairs of its own for 5c and 5d.** High on a graphics card with its own memory has the filmic curve and eye adaptation, which lifts a dark room by up to a third. Low has neither, and **an integrated card has neither on any tier** (read). So only the low pair shows whether the side turned from the light is still light enough, and whether the crust of the lava is too bright. The step is called `lowrooms`. **If it does not run, limit a yes:** `tiers: 'mid high', igpu: false` in the page, and low waits.

**Stronger colours on low** ([`day-paler-than-the-original.md`](day-paler-than-the-original.md)): low has no curve, so the change can be worked out from a finished picture (the last pass is known; its dither and the smoothing of edges are left out). Three pictures: the colours are 9 to 15% stronger, the mean brightness falls by 1 to 2 levels of 255, no channel moves by more than 17. The sky is bluer and the moss greener, nothing glares (seen on the noon pair). Smaller than on high, where noon is also dimmed less. Night on low was not worked out: there is no picture of it yet.

## A. Needs your answer (about 35 minutes)

"Off unless yes" means that silence keeps it off. "On unless no" means that it ships unless you stop it.

| | look | open | good | fault to look for | tier, cost | without an answer |
|---|---|---|---|---|---|---|
| 1 | **Short shadows where things touch the ground** (contact shadows, OT3-1133). On already, never judged: the old pictures were taken on wet ground | step `light`: `s2005/light-looks.html`, rows `contact`: `seyda-morning`, `balmora-afternoon` | a short dark line at the foot of posts, walls and people | a dark halo round people; a dark film over whole walls; dotted or crawling edges; anything too dark | pictures: high only; mid gets the same look. GPU 0.3 ms mid, 0.5 high (estimate) | **on unless no**. Advice: if in doubt, off |
| 2 | **Stronger colours by day** (OT3-2529, row 71) | same page, `daycolour`: `docks-noon`, `balmora-noon`, `balmora-moon`, `mages` | a bluer sky and greener moss | pale stone glares more; the night or the room gets too dark; lamps too orange | all tiers, next to nothing | off unless yes |
| 3 | **No people's shadows indoors on low** (OT3-1672, row 63) | same page, `indoorshadow`: `arrille`, `mages`, **low** | you do not miss anything | people seem to float. `mages` must show shadows on the "before" side; if it does not, judge by `arrille` alone | low: saves 0.2 to 0.4 ms of main thread (estimate) | stays as today (shadows) |
| 4 | **Sun as bright as the original's at most** (OT3-2456) | same page, `suncap`: `seyda-noon`, `skaal-noon`, **low** | faces, snow and pale walls show their texture | the whole sunny side too dark or flat | low, next to nothing | off unless yes |
| 5 | **Fewer drop rings on water in rain** (OT3-2503, row 73). **Follows separately, about 16:45** | step `rainlite`: `outdoor-looks/index.html`, `rain-shore`, `rain-sea`, three frames each, **low** | the sea still looks rained on | a visible grid, or water that looks dry | low: 7 ms less graphics time with half a screen of sea in rain (computed for a small laptop) | off unless yes. **Please answer by 18:00:** low's shader list is recorded right after |

## B. Decided, please check for faults (about 20 minutes)

| | look | open | good | fault to look for | tier, cost |
|---|---|---|---|---|---|
| 6 | **Smooth edges** (SMAA, OT3-2069) | step `smaa`: `outdoor-looks/index.html`, `edge-roofs`, `-trees`, `-fence`, `-leaves`, `-hair`, `-night`. Then steps `edges` and `edges-nosmaa`: `edge-aa/webgpu-edgeaa.html`, the `-zoom` pictures (left: no smoothing, right: with; `edges` is the new way, `edges-nosmaa` the old) | roof lines and ropes without steps | thin ropes and twigs with gaps; writing or the frame of the HUD gone soft; leaves turned to mush | high, not on integrated graphics. 17 MB at 1080p, 30 at 1440p; time not measured |
| 7 | **Clean ghosts**: people at another stage of a quest (OT3-2475) | step `ghosts`: folder `s2140`. **Open `room` first**: nothing checks for a wall in the way. Then `day`, `fog`, `night`; both renderers | one clear, see-through person | teeth, eyes or the far arm showing through; holes; armour without a body; the two renderers differ | all; at most 8 near ghosts are drawn twice. `twenty` prints frame time before and after |
| 8 | **Chimney smoke in the light of the hour** (OT3-1296) | step `outdoor`: `outdoor-looks/index.html`, `plume-midnight`, `-sunset`, `-steam`; `plume-noon` should look the same on both sides | dark smoke at night, warm at sunset | smoke that vanishes at night, or square edges | all, nothing |
| 9 | **Fine grain up close** (OT3-2213), indoors only | step `light`, `grain`: `arrille-wall`; `arrille` is the control | the wall has a surface at arm's length | a small copy of the painting repeated; a seam; **the face, hair or clothes in `arrille` change: they must not** | mid and high, not on integrated graphics; 0.3 to 0.5 ms on such a chip (estimate), less here |
| 10 | **Calmer relief on walls** (OT3-2511) | step `relief`, about 17:00: `relief-adobe` (biggest change), `relief-telvanni` (likeliest to be too strong) | plaster lies flat; stones stand out of their joints a little | a wall like foil; stones that stick out too far; light joints that stand up | mid and high; nothing per frame, made while loading |

**Repaired meshes** (OT3-2480), step `light`, at the end of `s2005/light-looks.html` under "Repaired meshes". Single pictures, no "before":

| picture | where | good | fault |
|---|---|---|---|
| `mages-stairs` (shows the most) | Balmora, Guild of Mages: the wall of the stairs from behind | a whole wall | a hole one can look through |
| `arrille-brace` | Arrille's Tradehouse, upstairs: the slanted brace under the beam | a whole piece of wood | a missing side |
| `barrow-rock` | Eddard Barrow, Solstheim: the vault over the way in | rock on every face | grey streaks. It may be missing: a wolf skeleton can attack during the picture. That is no fault of the mesh |

## C. The whole picture beside the original (5 minutes)

Step `retail`: `s2145/index.html`: the original (an imitation), high, mid, low in one row. Not a question, but five faults of the last build must be gone:

- the small map nearly white (OT3-2521);
- a grey veil in front of the sky on high and mid (OT3-2522);
- surf on the still creek, view `water` (OT3-2528);
- fine upright stripes on walls close by (OT3-2466);
- dark bands on trees in fog (OT3-2495: s2145 has no fog, so look in `ghosts`, view `fog`).

**On every picture:** black or missing surfaces, a bright line where two pieces of ground meet, water that ends in a straight line. One such picture stops the release sooner than any look above.

## To turn something off

| where | how | works for |
|---|---|---|
| everybody, no new build | in the server's config `[fx] off = ["contact"]`, then a restart of the server; each player gets it at the next page load | `contact`, `smaa`, `ghosts`, `plume`, `grain`, `relief`, and `suncap`, `daycolour`, `rainlite` once on. `gennormals` takes all relief away |
| yourself, one visit | add `?contact=0` (any name above) to the address; `=1` turns it on | the same names |
| **no switch on the server** | row 3, shadows indoors: only `?indoorshadow=0` for one visit. For everybody it is a change to the page | |

**Turning something on** for everybody (rows 2 to 5) is a change to the page, and must be in before new code stops on 24 December, 12:00 UTC. `[fx]` can only turn off.

## Not in these pictures

- **People easing from one movement into the next** (row 72): not for Christmas. Two engine faults come first (OT3-2571), and nobody has fixed them.
- May follow if the graphics card is free: grain outdoors, the other three relief walls, the first ten minutes, the films of movements. No answer is needed for them.
- **Nobody can judge these at Christmas, so they stay off:** softer ground far away on low (`aniso=8`, row 74), shoreline, foam, haze and moonlight on low, grass (rows 45, 62), lamp posts from afar, banks mirrored in water.
