# Weather and water beside the original, on WebGPU (pass 340)

OT3-1065, notes only, 2026-12-23. Read at `e1980d5cb`. The comparison is with OpenMW's rules and Morrowind's own numbers and meshes, because nobody can put the original game next to it here.
*Seen*: in pictures of build `e737b718` (high, WebGPU, noon unless it says otherwise), which is older than the mends named below. *Computed* and *read* mean that nobody has looked.
Low tier: [`low-against-the-original.md`](low-against-the-original.md), section 2. Names and numbers in the cfg: [`names-that-must-exist.md`](names-that-must-exist.md).

**In one sentence: one new difference was found, the dust of ash and blight storms, which is about half as thick as it should be. Nothing new is plainly wrong. Snow, blizzard and the view under water have no picture at all.**

## 1. Part by part

| part | against the original | kind | how sure |
|---|---|---|---|
| Rain and thunder: number of drops, speed, lightning in fog and light | as OpenMW | none | read |
| Dark bars among the drops, stripes and white dots on wet rock | our faults, mended for the next build: OT3-2473, 2466, 2474 | was wrong | seen before the mend, not after |
| Lightning strikes at a different moment on each player's screen | the original has one player; draft `sw1-lightning.diff`, OT3-1693 | multiplayer | read |
| **Ash and blight: the veil of dust** | **about half as thick**, section 2, OT3-2838 | a side effect of two softenings | seen thin; the share is computed |
| Snow and blizzard | magenta clouds (OT3-2652) and silent blizzards (OT3-2656) are mended; the rest reads as OpenMW | was wrong | read, no picture |
| Snow, ash, blight and blizzard after a door | they are there at once: the mesh carries saved particles over their whole life (corrected in pass 341; pass 340 said they start from none) | what the original does was not checked | counted in the retail meshes, loader read |
| Fog by weather and hour | sky and fog meet at the horizon without a band. Sky over fog value: storm (115,122,132) over (97,104,115), ash (136,86,70) over (124,73,58), fog (168,202,222) over (150,187,209) | none | seen, measured |
| Weather by region, and the change from one to the next | the told weather is set at arrival, before the first picture; the change takes about 67 s at the usual rate | none | read |
| Easing of that change (OT3-1515) | ours is a curve | choice | read |
| Sky, sun and cloud colours at dawn and dusk | the cfg's four times of day, as OpenMW ([`sky-time-of-day-colour-curves.md`](sky-time-of-day-colour-curves.md)) | none | read; the only dusk picture is from the Grazelands |
| Size of the moons | were too small, mended (OT3-2660) | was wrong | read |
| Moons behind clouds | as OpenMW | none | read. The four night pictures show stars and clouds and no moon |
| Moonlight and moon shadows | ours (OT3-1142) | choice | seen |
| Rain rings, waves, sea and shore | in order; the bright blue sea in fog is OT3-1541 (draft) | was wrong | seen |
| Under water: how far one sees, its light and colour | the original's range is back (OT3-1326), light and region tint follow (OT3-1335). The 35 m wall in `archive/underwater-view-diving.md` is out of date | mended | read, no picture |

## 2. The dust of a storm

**Seen.** In the ash storm the puffs change the sky by only 3 to 12 of 255 from frame to frame. The storm looks like brown fog with a few flakes.

**Why.** Every soft particle is multiplied by 0.845 and by two terms for the angle of view (`lib/particle/soft.glsl`, OpenMW's own choice). On top of that, OT3-1260 fades a puff over its last 450 units before the eye.

| mean cover of the puffs (computed) | into the storm | across it | with it |
|---|---|---|---|
| without either softening | 0.50 | 0.38 | 0.20 |
| soft particles only | 0.37 | 0.28 | 0.13 |
| ours | 0.28 | 0.21 | 0.07 |

From the six emitters of `ashcloud.nif` (size, speed, lifetime, spread), by simulation. The puff's texture is approximated, so trust the ratio and not the third digit.

**What to do.** First look; it needs no code: `sea-ashwind` (s2009's scene) as it is, with `?eyefade=0`, and with `?nosoft=1`, which is nearest to the original's rule. The near fade must stay: without it a puff fills the screen and vanishes in one frame.
If it should be thicker, raise the alpha of the storm's systems only. Whether alpha above 1 survives to the shader has not been checked. Engine rebake. **A look decision, so it is not made here.** The same 0.845 dims every soft flame and smoke by 15% on every tier.

**Added in pass 341:** the fog of a storm is also thicker than by the original's rule ([`distant-land-and-horizon.md`](distant-land-and-horizon.md), section 3), so judge both together: add `?fogend=40960` to the three pictures.

## 3. Next

1. Pictures nobody has: snow, blizzard, blight, under water by day and night, dawn and dusk at the docks, a moon in the sky.
2. The three storm pictures of section 2.
