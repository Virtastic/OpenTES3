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
| Lightning strikes at a different moment on each player's screen | the original has one player; mended on ot3-january, not played yet (OT3-1693) | multiplayer | read |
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

**Corrected on 2026-12-25 (OT3-2838, by reading; not seen).** It is worse than the table, and a fault of ours. The near fade also multiplies by the angle between the line of sight and the particle's
normal, on the belief that the normal faces the camera. It is one fixed direction, (0.3, 0.3, 0.3) in the storm's own space (`nifosg/particle.cpp`), on both renderers. So the dust depends on where one looks. Reckoned again, mean of eight directions, level view:
the original 0.41, soft particles only 0.36, **ours 0.11, and 0.025 in the thinnest direction**. Snow and the small flakes have the same loss, which fits the thin snowfall of `65b8c54f`.
`?fulldust=1` (off) fades by the distance alone, over half a puff's size: 0.32, and 0.36 once OT3-1254 has taken out the 0.845. What is still missing is the near fade itself, which must stay. No cost: the same puffs, the same pixels.

| share of the picture covered, mean of eight directions | original | today | `?fulldust=1` | with OT3-1254 too | today in the thinnest direction |
|---|---|---|---|---|---|
| ash storm, puffs | 0.45 | 0.11 | 0.34 | 0.38 | a tenth of the original |
| blight storm, puffs | 0.42 | 0.10 | 0.31 | 0.35 | a tenth |
| snowfall | 0.0088 | 0.0015 | 0.0071 | 0.0085 | a twelfth |
| blizzard, clouds | 0.19 | 0.05 | 0.14 | 0.16 | an eighth |
| blizzard, flakes | 0.0028 | 0.0009 | 0.0022 | 0.0026 | a seventh |

Reckoned again for all kinds with the alpha of the game's own textures and the figures of the four models (so ash is 0.45 here, not 0.41). The small flakes of ash and blight (4.5 units) cover next to nothing; they go from 0.24 to 0.84 of what they were.
**All of them pass through one place, the weather loop of `sky.cpp`, and it is the only one that fades particles by an angle.** Smoke, steam, waterfalls and flames have no near fade, so they never lost anything; material files and shader properties are for surfaces, with real normals. Rain is made outside that loop, without soft particles, so it has no such fade. Only a mod's model could still ask for the rule by the angle on particles (its own `soft_effect` data).
Ash and blight turn with the storm, which blows away from Red Mountain: their thin way to look is half into the wind, to the left (and its opposite). A blizzard always blows north and its model stands the other way: half into the wind, to the right, south-west and north-east. Snow does not turn: south-east and north-west.
The nodes inside the models were read too: those of the dust and of the snow leave the normal's direction as it is, those of the blizzard's drifts turn only its height, and those of its flakes also turn it by 7 degrees.

**Can one still find the way?** What is left of a wall's contrast behind fog and particles, by reckoning (fog from the table of [`distant-land-and-horizon.md`](distant-land-and-horizon.md), section 3; full = with OT3-1254):

| at | original | low, today / full | high, today / full |
|---|---|---|---|
| blizzard, 500 units | 0.30 | 0.69 / 0.67 | 0.50 / 0.49 |
| blizzard, 750 | 0.28 | 0.43 / 0.41 | 0.30 / 0.28 |
| blizzard, 1,000 | 0.27 | 0.18 / 0.17 | 0.10 / 0.09 |
| ash, 500 | 0.53 | 0.94 / 0.72 | 0.94 / 0.72 |
| ash, 1,000 | 0.43 | 0.89 / 0.61 | 0.69 / 0.47 |
| ash, 1,500 | 0.39 | 0.69 / 0.47 | 0.44 / 0.29 |
| blight, 750 | 0.49 | 0.90 / 0.66 | 0.62 / 0.46 |
| blight, 1,000 | 0.46 | 0.70 / 0.50 | 0.48 / 0.34 |

Near by one sees more than in the original. Farther off one already sees less, from the fog, not the particles. In a blizzard the switch takes 0.02 at most. In ash and blight it takes more, and on high the original is passed from about 1,100 (ash) and 700 units (blight) on.
For somebody who stands still, particles alone never hide more than the original's: every fade is at most 1. (With `?blizzard=1` the flakes keep their place in the world, so a runner meets other ones than in the original.) If the storms are too thick then, the fog is what to thin (`?fogend=40960`), not the dust.

Pictures: s2009, look `fulldust`.

**What to do (before that).** First look; it needs no code: `sea-ashwind` (s2009's scene) as it is, with `?eyefade=0`, and with `?nosoft=1`, which is nearest to the original's rule. The near fade must stay: without it a puff fills the screen and vanishes in one frame.
If it should be thicker, raise the alpha of the storm's systems only. Whether alpha above 1 survives to the shader has not been checked. Engine rebake. **A look decision, so it is not made here.** The same 0.845 dims every soft flame and smoke by 15% on every tier.

**Added in pass 341:** the fog of a storm is also thicker than by the original's rule ([`distant-land-and-horizon.md`](distant-land-and-horizon.md), section 3), so judge both together: add `?fogend=40960` to the three pictures.

## 3. Next

1. Pictures nobody has: snow, blizzard, blight, under water by day and night, dawn and dusk at the docks, a moon in the sky.
2. The three storm pictures of section 2.
