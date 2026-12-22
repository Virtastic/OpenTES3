# One hour with the Christmas pictures

OT3-1065, pass 330, written 2026-12-22 before the build exists. **Nothing here has been seen yet.** Pictures: WebGPU, high tier unless a row says otherwise.
They lie in `~/opentes3-work/logs/rc-<sha>/pictures/<step>/`; `<sha>` is the new build. **Answers are due on 23 December, 18:00 UTC.** Times are estimates.

**How to look.** Open the page named in the row, look at "before" and "after" at full size (100%, not fitted to the window), and only then at the difference picture:
it shows *where* something changed, never whether it is better. Frame times on these pages come from a desktop card and say nothing about a small laptop.

**If a run is marked FAILED,** read the reason first: many failures are about one view, and the other pictures are still good. A page can also hold rows of an earlier run: go by the date and the build.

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
