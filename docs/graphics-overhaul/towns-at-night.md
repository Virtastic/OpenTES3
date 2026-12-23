# Towns at night (pass 341)

OT3-1065, notes only, 2026-12-23. Seen: the four moonlight pictures of s2005 (WebGPU, high, 22 December). The rest is computed from the retail files or read. What the lamps do by day: [`archive/lights-exterior-lamps-day-night.md`](archive/lights-exterior-lamps-day-night.md). The moon: [`night-light-from-masser.md`](night-light-from-masser.md).

**In short: towns look flat at night because almost none of their ground has a lamp on it, and no window is lit.** The light limits are not the reason. Windows that glow would help most, in my judgement, and wait for the new engine. Lamp posts from afar are ready behind a switch. Nothing new and small is worth adding before Christmas.

## 1. How much of a town the lamps light

Ground within 500 units of a house, a point every 64 units; clear night, no moon, open ground; walls, platforms and shade not counted.

| town | lamps | ground where lamps add 20% or more | nearest lamp, median distance |
|---|---|---|---|
| Balmora | 39 | 4% | 705 |
| **Ald-ruhn** | **3** | 1% | 3,981 |
| Sadrith Mora | 39 | 8% | 945 |
| Seyda Neen | 11 | 5% | 1,215 |
| Suran | 23 | 7% | 687 |
| Pelagiad | 10 | 4% | 1,464 |
| Caldera | 19 | 1% | 658 |
| Ebonheart | 51 | 0% | 612 |
| Dagon Fel | 13 | 19% | 930 |
| Vos | 18 | 27% | 752 |

**Vivec (118 lamps) cannot be judged this way:** its lamps hang over the cantons' walks, not over land. In none of these towns do lamps double the light on more than 2% of the ground.

- **The placement is the original's.** Ours reach 1.75 times as far; in the original's rule Balmora's lamps did not reach the street at all. So this is no fault of ours.
- **Seen in Balmora without a moon:** ground and walls in nearly one grey, one orange patch at the edge of the picture. With Masser up: one clear house shadow, much better. Masser is up half of the night.

## 2. What changes while one walks

| what | how much | state |
|---|---|---|
| A lamp's **light** on the ground appears at once with its cell | 9 of 3,256 crossings (0.3%), mostly camp fires in the wilds | **not worth a mend.** `?lightdist=7168` would end it, but a shorter value once broke the keys (s64, never explained) |
| The **lamp post** appears with its cell | 1,205 crossings on high, 425 on mid (pass 327, hills not taken off) | `?farlamps=1` (OT3-1406), off, needs its pictures |
| Lamps dropped because too many reach one object | none on pieces of half a cell or less at 32 lights | done (OT3-1045) |

## 3. What helps, best first (original textures only)

| what | gain | cost | state |
|---|---|---|---|
| **Windows that glow** (OT3-1245) | the largest: Pelagiad, Balmora, Seyda Neen and Skaal look lived in (seen in pictures made outside the engine) | a few operations on panes | designed, step 2 of the new engine. Ald-ruhn gains most: it has 3 lamps |
| **Lamp posts from afar** (OT3-1406) | towns are seen from a distance at night | a few draws a town (guess) | built, off |
| **Moonlight** (OT3-1142) | shape and shadow for half of the night | none | on for mid and high |
| Lamps mirrored in water | the canals of Balmora and Vivec | the reflection picture must draw things: dear | not proposed. A cheap streak per lamp is an idea for the new engine |
| Stronger or wider lamps | more lit ground | none | not proposed: moves away from the original |

**How dark is dark:** open ground in the four pictures is at 15 to 50 of 255. Dark, but it can be read. No change proposed.

## 4. Look at next

No picture of Ald-ruhn, Sadrith Mora or a Vivec walk at night exists. s1280 has only a street of Balmora and a canton from the shore. Three more places are written, not run: `ot3-1065-night-town-places.diff` in `~/opentes3-work/gfx-diffs-combined/`, then `MEASURE_ON=1 SCENARIOS="s1280" DRAWUP_PLACES=aldruhn-street,sadrith-street,vivec-walk DRAWUP_HOURS=night`, once as it is and once with `DRAWUP_QUERY=&farlamps=1`.
Tools: `~/opentes3-work/gfx-diffs-combined/tools-pass341/townlight.mjs`, `lampwalk.mjs --models`.
