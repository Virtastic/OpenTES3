# Your own figure in third person, and what a friend sees of it

> **Rebuild (pass 328): mostly stays.** Light on people, the camera and what is worn are not replaced; only the shadow pass changes there (`SHADOW.md`).

OT3-1065, pass 354, 2026-12-23, notes only. The second of the three gaps named in pass 353.
**How sure.** *Computed*: worked out from the code's own numbers. *Read*: from the code. **Seen:** four pictures of a Dark Elf in shirt and trousers from behind, high, WebGPU, `65b8c54f` (s2005 `spells-*-shield-1` by day and by night, `barrow-rock`, `dwemer-hall`; the last two by accident, after the character had died). Low, armour, robe, the face and the feet were not in them.
What the original does is only stated where the game's data or an older note says so.

## In short

- **No cheap, clear fault was found**, in the code or in the four pictures there are. The figure is upstream's, part for part, and the light on it was compared with the original in [`people-up-close.md`](people-up-close.md).
- **The worst thing a new player can see is known and has its switch:** a torch in the hand indoors burns out one's own face and hand, on every tier. `?peoplecap=1` (OT3-2871) is off until the maintainer says yes.
- **New: on low your own shadow is cut short.** With the sun behind the camera its far end is gone for about a third of the day, and it is gone altogether when one zooms out to about 500 units.
- **New: on low, in weather without sun, nothing at all ties the figure to the ground.**

**What the four pictures show:** light on skin, hair and cloth is even, by day and by night; no shine like plastic, no dark rim round the figure. The sleeve is set off from the shirt by a hard edge at the shoulder, lighter than the back; by the code that is the original's own mesh and texture (section 3), not compared with the original here. Nothing to mend found.

## 1. Ranked

| # | what a player sees | tiers | why | improvement | cost | needs | priority |
|---|---|---|---|---|---|---|---|
| 1 | **Torch in the hand indoors: face, hand and nearby metal burn out** (skin over full light: 25 to 53%, original 0%) | all | the torch's light is 17 to 30 units from the face and is not stopped at 1 indoors | `?peoplecap=1` | none | a yes; page value | **P1** |
| 2 | **Own shadow ends in nothing** (section 2) | low | the one shadow map ends 512 units from the *eye*, and the eye is already 229 from the feet | reach 768 (`?shadowdist=768`) | 25 to 50 draws in a town, 0.05 to 0.15 ms, two to three times that on a weak processor (estimate of [`low-tier-looks.md`](low-tier-looks.md)) | page value, paid for by a saving first | P2 |
| 3 | **The figure floats in cloudy weather, rain and storm** | low | the shadow pass is skipped without a sun (OT3-1187), and low has neither corner shade nor contact shadows | one soft dark patch under each person nearby | one small draw a person, or one for all; not measured | engine bake, a design for slopes and stairs | P3 |
| 4 | **Movements snap** from standing to walking to turning | all | as upstream's default; the eased form is finished but has two faults (OT3-2571) | `?animblend=1`, after the mend | about 8 µs for each person who changes movement | engine bake for the mend | P2, row 8 of [`after-christmas-looks.md`](after-christmas-looks.md) |
| 5 | **In rain a cloth shirt goes dark and shiny on the shoulders; hair, skin, leather and metal stay dry** | mid, high | `materials.yaml`: cloth inherits `wet: true`, the others say `false`. A porch does not count as cover, for people or for the ground | look first. If it looks odd: cloth `wet: false` | none | rebake of the data | P3 |
| 6 | **The head fills the screen under a low ceiling** when one looks down | all | the camera stops 5 units before what it hits, and nothing hides the body then. With a wall *behind*, it stays about 24 units from the body's middle, outside the head | hide the own body while the camera is nearer than about 30 units | none | engine bake | P3 |
| 7 | **Seams at neck and shoulder, angular heads** | all | the original's meshes | smoother normals made at load | load time only | rebuild | P3 |

## 2. The own shadow on low (computed)

Camera 192 units behind, level, sun straight behind it: the worst case. The figure is 128 units tall, sunrise at 6, night at 20. Strength of the shadow in per cent, **at the feet / in the middle / at the head's end**:

| hour | shadow's length | low today (512) | low with 768 | mid, high |
|---|---|---|---|---|
| 13 | 24 | 100 / 100 / 100 | 100 / 100 / 100 | 100 / 100 / 100 |
| 10 and 16 | 105 | 100 / 100 / 93 | 100 / 100 / 100 | 100 / 100 / 100 |
| 9 and 17 | 180 | 100 / 100 / 59 | 100 / 100 / 100 | 100 / 100 / 100 |
| 8 and 18 | 331 | 100 / 65 / 0 | 100 / 100 / 75 | 100 / 100 / 100 |
| 7 and 19 | 786 | 100 / 0 / 0 | 100 / 55 / 0 | 100 / 100 / 100 |

| values on low | head's end under half strength, share of 7 to 19 h | shadow at the feet starts to fade at zoom | gone at zoom |
|---|---|---|---|
| **512, fade from 0.6 (today)** | 31% | 281 | 497 |
| 512, fade from 0.8 | 24% | 390 | 497 |
| 768, fade from 0.6 | 12% | 444 | 758 |

- The usual distance is 192 and the wheel goes to 800 (`camera.lua`), so a player who zooms out on low has no shadow at all.
- With the sun in front or to the side the shadow ends nearer to the eye and is whole for longer.
- **A free half step:** `?shadowfade=0.8` on low. The fade was made wide (OT3-1042) because houses and hills came in with a hard line; on low houses cast nothing. Hills still do, so look at a slope before turning it on.
- Both can be tried in the browser without a build. The saving that would pay for 768 is the indoor shadow pass (`?indoorshadow=0`, 0.2 to 0.4 ms), which waits for a yes of its own.
- In first person there is no own shadow on any tier, as in upstream OpenMW (OT3-1211).

## 3. Part by part

| part | we have | original and upstream | verdict |
|---|---|---|---|
| **Light on skin** | every tier: soft light past the edge of shade, a faint rim (`skinAmount`, `objects.frag`); per pixel | plain light per corner of the mesh | in order; head and bare parts alike, so no seam (computed, ten races) |
| **Metal, glass, cloth** | mid, high: classes of `materials.yaml` and generated relief on gear; skin and hair get none. Low: the original's light | an enchanted glow at most | in order by computation; the relief on armour has not been judged at this distance |
| **Shadow and shade at the feet** | mid, high: shadows, thin contact shadows with a sun, corner shade always (not on built-in graphics). Low: section 2 | the original offers simple shadows of people only; upstream has shadows off by default | low is the gap |
| **Shadow indoors** | people only, along the room's fixed light, not away from the lamp. `?lampshadow=1` turns it (OT3-1178), off | as above | known, [`perf-indoor-shadows.md`](perf-indoor-shadows.md) |
| **Helmet, hair, robe** | helmet takes the hair off; a robe hides chest, arms and legs and leaves shoulder plates, gloves and boots | the same code as upstream (`npcanimation.cpp`) | in order |
| **Hands on the weapon** | the weapon hangs on the hand's bone; a bow's arrow and a crossbow's bolt are attached by the animation | same | in order |
| **Weapon put away** | vanishes | as in the original; upstream can show it on the back or hip (`weapon sheathing`, off) | leave; it needs models the original does not have to look right |
| **Shield, torch** | put away with a two-handed weapon, back afterwards | same | in order |
| **Tail, beast feet** | own skeleton; boots and closed helmets refused | same | in order |
| **Turning** | the body turns with the view, legs and chest together | as in the original; upstream's `turn to movement direction` and `smooth movement` are off | leave: friends' copies are timed for it |
| **Camera at walls** | ball of 5 units, everything but people stops it; comes back at 100 units a second plus the distance | upstream's | in order but for row 6. A wall *beside* the line can fill a side of the picture: finding 017 of OT3-1063 |
| **Camera when idle** | circles the figure after a while, 3 degrees a second | the original's own setting (`fVanityDelay`) | in order. It is the moment in which most people look at their figure |

**First person against third:** the same parts, light and gear. First person draws at another depth so that hands do not enter walls; third person does not, rightly. The torch fault shows in both, and one switch mends both.
In first person the race's weight is left out of the arms, as upstream does. So a broad Nord's arms are thinner there than in third person.

## 4. What a friend sees of the same figure

| | sent or made | verdict (read, unless a finding says it was run) |
|---|---|---|
| Face, hair, sex, race, height, build | sent as one record; the friend's page builds the same figure | the same |
| Vampire, werewolf | in the same record | the same |
| Gear, also self-enchanted, and its glow | every worn slot | the same, since findings 906 and 2102 |
| Light and shadow on it | the friend's own tier | a friend on low sees your figure as low draws it |
| Torch | the copy carries the light too | the same; also the burnt face of row 1 |
| Weapon out or away, sneaking, looking up and down | bits and angle in the pose | the same; the first sight no longer draws the weapon again (finding 1902) |
| Pace of walking and running | the copy follows the owner's place at the owner's speed | findings 456, 571, 576, 579, 1971, 1972 are in the Christmas build |
| Turning on the spot | by the owner's angle, under 0.02 rad held back | **corrected in pass 356:** trembles when the turn is slow, OT3-3330 |
| Swings and hits | see [`a-fight-as-one-picture.md`](a-fight-as-one-picture.md) | OT3-3323 |
| Drawn up to | the land's end; fades there on low, appears whole on mid and high | OT3-3299 |

## 5. Pictures that are missing

One scenario would answer nearly all of it. The test hook `cam:3p` exists, and the pose mirror tells the camera's place. One character on low and high, camera at 192, with the original's data beside it if possible:

1. Seyda Neen, 9:00, sun behind, once at 192 and once at 500 (rows 2 and 3), then the same in rain (rows 3 and 5).
2. In heavy armour with a helmet, then in a robe over it: from behind, from the side, and the face by the idle camera.
3. In a cave with a torch, with and without `?peoplecap=1` (s2005 has this place; from the front).
4. Under a low ceiling, looking down (row 6).
5. A second player who looks at the first in 1 and 2, on the other tier.

Until then: **no sentence in the release notes should praise the own figure.**
