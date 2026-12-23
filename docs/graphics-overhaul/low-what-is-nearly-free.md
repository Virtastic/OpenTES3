# Low: what it lacks against mid, and what it could have almost for free (pass 342)

OT3-1065, notes only, 2026-12-23. Looked at: the pictures of s2145 (build `fa9f1157`, 22 December) on low, mid, high and beside the imitated original. Costs come from [`low-tier-looks.md`](low-tier-looks.md) and [`low-against-the-original.md`](low-against-the-original.md); **no look has ever been timed on an integrated card.** *Computed* is for a UHD 620 at 1920x1080.

**In short:** three things, under 1 ms together. **Fog that starts earlier** (0 ms), **moonlight** (0 ms or less), **a soft shoreline with foam** (0.6 ms). All three are in the code and off. The first two have their pictures booked for tonight. The shoreline has none on low: that is the one gap.

## 1. What a new player on low would call ugly

| # | what one sees | how sure | the mend | cost on low |
|---|---|---|---|---|
| 1 | **A tree half crisp, half white ghost; hills that end in a white wall** | seen (`low-street`, `low-water`) | `?lowfog=1` (OT3-2742) | 0: a few additions a frame |
| 2 | **Water like a blue sheet, cut off hard at the bank and at posts** | seen (`low-street`, `low-water`); mid shows the bottom and a soft edge | `?shore=1&foam=1` (OT3-2067, OT3-1147) | 0.4 + 0.2 ms with half a screen of water (computed) |
| 3 | **Things do not stand on the ground**: no shade under the footbridge, beside houses, under the guard on the pier | seen, against mid | building shadows: hundreds of draws. People's shadows reach 7 m; to 11 m they cost 25 to 50 draws | **not free**, and it is main-thread time, which low is short of |
| 4 | **People appear at 43 m** | counted | rebuild 3 | about 0.45 ms of main thread a person (measured, one live session) |
| 5 | **Nights lit from the wrong side** | read | `?moonlight=1` (OT3-1142) | 0; saves the shadow pass on moonless nights |
| 6 | **Everything in the shade is evenly lit** | seen; low has no occlusion | light by direction, section 3 | about 0.1 ms (computed) |
| 7 | **Leaves cut out with stairs** | seen, **the same on mid and high** | OT3-1126 | dear: 53 to 60 draws a tree instead of 5 or 6 |

**Corrected:** low does have smooth edges. The pass runs on every tier (`loadChain`, read), and in the pictures roof lines and ropes on low are as smooth as on mid, while the imitated original has stairs. Only leaves stay hard. The older note said low has none.

## 2. Everything mid has and low does not

| | cost on low | verdict |
|---|---|---|
| Moonlight | 0 or less (read) | **take** |
| Shore colour, soft waterline | 0.4 ms (computed) | **take** |
| Foam | 0.2 ms (computed) | **take**, with the shoreline |
| Haze | 0.7 to 1.1 ms (computed) | after a week of live `gpuMs=`. `lowfog` gives most of it for nothing |
| Grain up close | 0.3 to 0.5 ms (estimate) | off on low by the maintainer's decision |
| Small stars | up to 1.5 ms on clear nights (computed) | last |
| Bloom, filmic curve, eye adaptation | need the float picture | no |
| Occlusion, contact shadows, material highlights, wet ground, made normal maps | 0.3 to 3 ms each (estimate), or memory | no |
| Light on the sea bed (caustics) | not counted | no |
| Building shadows, second shadow map | hundreds of draws | no: main thread |
| 12,288 units of view, people to 7,168 | draws | no: main thread; people with rebuild 3 |

**What pays for it, if anything has to:** `?aniso=8` saves 0.3 to 0.6 ms, no shadows of people indoors saves 0.2 to 0.4 ms of main thread (question 3 of today), `?rainlite=1` saves 7 ms by the sea in rain (question 5). All computed or estimated.

**Checked for the shoreline on low (read):** `?shore=1` brings the water colour it needs along (OT3-2489), and the shader bake holds that water for low, dry and in rain, with today's rings and with fewer. So WebGPU will not fall back.

**The picture that is missing:** `MEASURE_ON=1 OUTDOOR_TIERS=low OUTDOOR_LOOKS=shore SCENARIOS="s2009"`, four pairs, about 15 minutes (a guess, from `lowfog` with five). Look at `shore-point` and `shore-dusk`: a soft edge, and no glow at 18:00. Foam is not in that pair; `?foam=1` can be added by hand.

## 3. New: shade that has a shape (OT3-2884, not built)

Outdoors the ambient light is one number for all directions, as in the original. On mid and high the occlusion hides that. On low, and on every integrated card, an eave, a wall and the underside of a bridge in the shade are lit alike.

- **What:** undersides get up to a third less ambient light, walls turned from the sun a little less than walls turned to it. **The ground stays as it is**: in the sun it is already 1.5 to 1.8 times as bright as the original's.
- **Why it is cheap (read):** the light function already works out "up" and its product with the surface's direction in every pixel, for the light of overcast skies. About six instructions on some 400.
- **It fits into the full budgets:** the strength goes into the unused fourth number of `sun_ambient`. No byte more in the frame block (512 of 512), no value between the stages (16 of 16), no shader key.
- **Not for Christmas:** it changes every lit shader hours before the bake, and it moves away from the original's flat light, so it needs a picture and a yes. Best done in the shared light function of the new engine, step 2.

## 4. Order

1. Tonight: the pairs `lowfog` (19:10) and `lowmoon`. A yes to either is one line of the page and must be in on 24 December (12:00 UTC by the checklist).
2. After the release: the shoreline on low, one pair, then on with foam.
3. With rebuild 2: shade with a shape, on every tier. With rebuild 3: people.
