# Solstheim and Mournhold: how they look (pass 361)

OT3-1065, notes only, 2026-12-23. Closed early for the release, so only what is new here; the rest is in [`solstheim-look.md`](solstheim-look.md), [`archive/snow-ice-solstheim.md`](archive/snow-ice-solstheim.md) and [`archive/fog-night-moonlit-haze-mournhold.md`](archive/fog-night-moonlit-haze-mournhold.md).
**How sure.** *Seen*: pictures of `65b8c54f`, WebGPU. *Read*: in the code of `307c57f5d`. *By hand*: one number put through our formulas. Of Mournhold there is **no picture at all**.

**In short:** one thing a player would report, **snow burnt to plain white at noon** on low and on laptops, and its mend is ready. Nothing black or missing was found.

## 1. Snow in the sun

| setting | Skaal village at noon, lower half of the picture | how known |
|---|---|---|
| low | 21% plain white; none with `suncap` | seen |
| laptop (built-in graphics) | 21% plain white; none with `suncap` | seen |
| medium or high **without** HDR | the same as low; `suncap` acts there too | read |
| high with HDR, in snowfall | the snow keeps its texture, nothing white | seen (step `snow2`) |
| medium or high with HDR, clear noon | snow of 0.7 to 0.9 brightness ends between about 229 and 247 of 255, so its texture stays (before the eyes adapt, which dims it further) | by hand, no picture |

- **Why:** at noon the light sums to about 1.4 and snow is nearly white, so the product passes 1. Only the film curve of the HDR scene holds that back. Without HDR nothing does.
- **The mend, `suncap` (OT3-2456):** outdoors the sum of the light stops at 1, as in the original. No cost to be seen (frame time the same within the scatter). Page only. It waits for the maintainer.
- **Balmora** gets slightly darker with it, **Seyda Neen** looks the same (seen).

## 2. Mournhold's five open places: does the outdoors work there?

They are interiors with a flag that says "behave like outdoors". Everything below is read, and it is the same code for both renderers.

| | there? | note |
|---|---|---|
| Sun, its direction and colour, day and night | yes | the weather runs in full |
| Shadows of houses and people | yes | as outdoors on the same setting |
| Sky, clouds, moons, stars, moonlight | yes | |
| Rain, storms, wind | yes | rain falls through arcades, as everywhere (OT3-1148) |
| Wet ground (medium, high with a separate card) | yes | |
| Day colours, `suncap` | yes, once on | |
| Night lamps | yes | |
| Haze over distance | **no**, on purpose | the land's haze would be nearly twice too thick at that height; a flat one is OT3-1277 |
| Water | mirrors the **city and not the sky** | OT3-1281. The sun's glint on it was missing and is mended (OT3-2699, not seen) |
| Merging of buildings into larger pieces | **no** | interiors have none, so each object is drawn by itself. What that costs was not counted |

## 3. Ranked, all for after Christmas except the first

| # | what | who | cost | risk | rebake |
|---|---|---|---|---|---|
| 1 | `suncap` on | low, laptops, medium without HDR | 0 | sunny walls a little darker | no, page. **Ready now** |
| 2 | Pictures of Mournhold: one bazaar, one long street, noon and night, laptop and high; and Skaal on high | - | one run | none | no |
| 3 | Count the pieces drawn in Mournhold; merge if it is dear | all | to be counted | middle: doors and scripts must stay apart | engine |
| 4 | Flat haze in Mournhold (OT3-1277) | medium, high, laptops | about 0 | none known | engine |
| 5 | Mournhold's water mirrors the sky (OT3-1281) | all | saves a second drawing of the city | look at a picture first | engine |
| 6 | Glittering snow, ice that looks like ice (OT3-1323, OT3-1330) | high | small | taste | engine |

## 4. Not looked at

Lamps and fog of the Clockwork City, ice caves, the glacier, Hircine's hall, the sewers of Mournhold, haze and shadows in the Hirstaang forest, Raven Rock as it grows, sea ice that may flicker against the water. The cell reader and the counting script were written but never ran.
