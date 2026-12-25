# Towns at night (pass 341; walls and windows added in pass 346)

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
**Walls (pass 346, computed).** Points on the upright faces of houses, at most 400 units above the ground, no shade counted. "Original" is its rule: light worked out at the corners of the triangles and cut at the lamp's radius.

| town | walls where lamps add half of the night's light: ours | original | walls where they double it: ours | original |
|---|---|---|---|---|
| Seyda Neen | 8.8% | 6.4% | 5.9% | 3.8% |
| Balmora | 6.0% | 3.5% | 2.9% | 1.8% |
| Pelagiad | 7.4% | 3.6% | 4.6% | 1.7% |
| Caldera | 2.6% | 2.8% | 1.4% | 1.1% |
| Suran | 7.2% | 4.1% | 3.9% | 2.0% |
| Ald-ruhn | 0.2% | 0.1% | 0.1% | 0.1% |
| Sadrith Mora | 5.1% | 3.6% | 3.7% | 2.9% |
| Vivec (whole cantons) | 2.2% | 0.7% | 1.1% | 0.4% |

So walls get a little more than the ground, and ours are lit as much as the original's or more (Caldera is even). **More than nine walls in ten have no lamplight in either.** The lamps are not the cure.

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

**Can windows glow sooner, on today's engine? (pass 346)** Yes, for three in five of them, and not in Balmora. Every material already has a light of its own (`emission`), which both renderers and all tiers read. The engine could raise it on the panes by the hour: C++ only, no shader change, no new texture.

| pane | of the 247 that shine | with the material's own light (drawn outside the game) |
|---|---|---|
| woven reed (Seyda Neen's shacks, fishing villages) | 62 | good |
| leaded glass (Pelagiad, Caldera, the Census office) | 47 | good, a little greener than the design |
| Mournhold, Skaal | 43 | good; the stained palace window keeps its green |
| **amber glass (Balmora, Ald-ruhn, Gnisis, Suran, Vivec)** | **95** | **poor**: the picture is nearly black, so it turns into dark green glass with yellow streaks, not a lit window |

- **Cost:** each lit pane leaves its merged chunk: at most 52 small draws in 7x7 cells (counted), on the main thread, where low is short; graphics card 0. Effort: two to three days with the test (a guess), engine rebake. Windows in distant, merged houses stay dark.
- **Risk:** by day a pane outside its chunk can be lit slightly differently.
- **Advice:** wait for step 2 of the new engine, which does all panes for less. Take this way only if that step slips past spring, or if WebGL2 is to have lit windows. **P3.**
- **What a newcomer would see in Seyda Neen, either way:** five lit windows at 21:00 (one at 18:30, none after midnight). From the ship's deck the nearest is the Census office, 2,400 units away; the reed shacks are over 5,000. In the village street four are within 2,100. Balmora has 19 at 21:00, Pelagiad 11, Caldera 23.
- **The ticket's text is wrong in one place:** the 89 stronghold windows belong to Dunmer ruins and stay dark, not to Imperial forts. The list and rules are on `ot3-fan-b6-nightwindows`.

**How dark is dark:** open ground in the four pictures is at 15 to 50 of 255. Dark, but it can be read. No change proposed.

## 4. Look at next

No picture of Ald-ruhn, Sadrith Mora or a Vivec walk at night exists. s1280 has only a street of Balmora and a canton from the shore. Three more places are written, not run: `ot3-1065-night-town-places.diff` in `~/opentes3-work/gfx-diffs-combined/`, then `MEASURE_ON=1 SCENARIOS="s1280" DRAWUP_PLACES=aldruhn-street,sadrith-street,vivec-walk DRAWUP_HOURS=night`, once as it is and once with `DRAWUP_QUERY=&farlamps=1`.
Tools: `~/opentes3-work/gfx346/tool/walls.mjs` (walls), `~/opentes3-work/gfx346/panes.py` and `panes.jpg` (windows; from game files, never commit), `~/opentes3-work/gfx-diffs-combined/tools-pass341/townlight.mjs`, `lampwalk.mjs --models`.

## Is a laptop's night darker than the original's? (pass 359)

**No, except in the shade the moon throws.** A laptop with built-in graphics is about a quarter darker than medium, because medium's picture adapts to the dark (up to half a stop, 0.75 computed; 0.71 and 0.77 measured at two spots of `midnote`). But every tier shows the picture at brightness 1.2, the original at 1.0.

Balmora's mossy ground at 1:00, brightness of 255, computed from the weather table, the light's code and the last pass:

| clear night | original | laptop, Masser up | laptop, no moon | medium, Masser up | medium, no moon |
|---|---|---|---|---|---|
| open ground | 22 | 38 | 38 | 50 | 50 |
| ground in a house's moon shade | 22 (houses throw none) | **13** | no shade | **17** | no shade |
| wall towards the light | 19 | 23 | 26 | 31 | 35 |
| wall away from it | 7 | 13 | 26 | 17 | 35 |

- Cloudy is the same within 2; in rain a laptop's open ground is at 35 against 22.
- **Check against the pictures** (`midnote`; the old night light on medium, worked back to the original's brightness): open ground 31 on the laptop against about 19, moon shade 6 against about 9. The ratios fit (1.7 and 0.6).
- **Assumed:** the original as our engine's code describes it (its unseen night light, no house shadows, brightness 1.0), and medium fully adapted. No picture of the original program was compared, and lamps are left out.
- **Nothing to change for Christmas.** If the shade is too dark for somebody, a little of the moon's light could fall into it as sky light (January, a matter of taste).
