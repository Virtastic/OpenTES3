# Armour, clothes, weapons and creatures that look like polygons (OT3-2612)

Counted 2026-12-22 over the 1,001 retail meshes that are worn, carried or alive in the three masters. Everything
is worked out on the player's device from their own meshes; no texture changes, nothing is hosted.
**Not run in the engine yet**: host tests and a host renderer only. Merged 2026-12-25 (`ot3-jan-shape`); the pictures to
judge it by are s990's OT3-2612 (eight weapons at one wall, with and without).

## What is wrong

| kind | files | triangles, median / 90% / most | bent edges (12 to 60 degrees) shaded apart |
|---|---|---|---|
| weapon | 205 | 286 / 530 / 991 | 19.0% |
| shield | 38 | 332 / 470 / 571 | 19.2% |
| helmet | 49 | 434 / 696 / 1,296 | 3.3% |
| cuirass | 45 | 949 / 1,758 / 2,420 | 5.7% |
| pauldron | 63 | 208 / 353 / 434 | 4.0% |
| boots | 51 | 132 / 440 / 2,870 | 2.8% |
| greaves | 71 | 112 / 218 / 338 | 1.9% |
| robe | 38 | 1,304 / 2,012 / 3,670 | 1.7% |
| creature | 89 | 2,477 / 4,106 / 6,510 | 3.4% |

- On armour and creatures the light is right already; the **outline** has the corners.
- On weapons the light is wrong too, the other way round: 5,238 edges sharper than 75 degrees are shaded as if
  they were round, so a blade has no edge.
- **Seen closest by far: the weapon in the player's own hands**, about 40 units from the eye. Somebody one talks to
  is 100 or more away.

## The early look: with the texture on, at the size it has on a 1080p screen

Share of the piece's pixels that change by more than 30 of 255, one halving (weapons: two):

| piece | distance | pixels changed | seen? |
|---|---|---|---|
| iron longsword | 40 | 42% | yes: the cut catches the light, the grip is round |
| iron mace | 40 | 11% | yes: haft, grip and collar round |
| chitin cuirass | 120 | 9% | when the two are side by side |
| steel helmet | 100 | 6% | the crown's outline, side by side |
| golden saint, dremora | 200 | 5%, 4% | hardly |
| guar | 200 | 4% | hardly; elbow and tail |
| steel shield | 100 | 3% | hardly |
| steel boot | 120 | 0% | no |

So the first version is **the player's own weapon in first person, and only that**. Armour and creatures are ready in
the maker (below) and wait for a yes: they cost much more for much less.

## The weapon in hand: `[Models] weapon close up`, `?weaponclose=1`, `[fx]` name `weaponclose`; off

- `components/nif/finershape.cpp` halves every bent edge of a smooth surface, on the curve its own normals describe
  (PN triangles), twice. A spike, a plate's border and a box stay as they are. An edge sharper than 85 degrees that the
  file shades as round gets the light of a real edge; from 57 degrees on also the line between a wide and a narrow side
  (blade and bevel).
- Closed by construction: one decision per edge of the welded surface of the whole file. Checked on the 990 files
  with a surface: open edges before = open edges after in every one.
- `components/nifosg/finergeometry.cpp` swaps the shapes of **this one instance** as the weapon is put into the first
  person hand (`NpcAnimation::insertBoundedPart`). The template, other people's weapons, the third person view, what
  lies on the ground, hits and the sim peer keep the file's mesh. Nothing pops: the weapon is finer before it is drawn.
- **Cost, on one weapon:** of 162 weapons 145 change; 322 triangles become 814 at the median, 2,892 at most; 401 more
  vertices (1,760 at most). No more draws. Working it out takes about 2 ms at the median and 11 ms at most (native, on a
  loaded machine; in the browser not measured), once per weapon taken out; the last eight are kept.
- **Unchanged:** bows and crossbows (they bend while they are drawn), five Nordic weapons and the Huntsman longsword of
  Bloodmoon (modelled with a normal per side, so nothing says they are round).
- Only the finer copy goes to the graphics card when it is made. (Until the review of 2026-12-25 it was put into the
  buffer of the file's mesh, and everybody's weapon of that kind was sent again.)
- While the switch is off: no work and no memory.

## Ready in the maker, not in the engine: armour, clothes, creatures

One halving, sides closer than 0.06 units (creatures: 0.1) left alone:

| kind | triangles | farthest a side moves, median / most (units) |
|---|---|---|
| helmet | x1.66 | 0.48 / 1.34 |
| cuirass | x1.59 | 0.76 / 1.29 |
| pauldron | x1.79 | 0.52 / 1.05 |
| boots | x1.70 | 0.54 / 1.28 |
| robe | x1.81 | 1.10 / 1.82 |
| creature | x1.58 | 1.13 / 5.72 |

- **Skin through armour:** 60 outfits of retail people, standing and walking, seen from 8 sides each, 17.7 million
  pixels. With hollows left flat (`mOutwardOnly`) no pixel shows skin where armour was; without it 4 do. The check does
  see it: skin blown up by one unit shows on 11,000 pixels of 12 outfits. The skin itself was the file's.
- Daedric, Dwemer and glass need `mStraightLines`, or the chin of a Daedric shield becomes an arc. Hard edges in the
  light are for weapons only: on helmets and shields they look like stains.
- It would follow the nearest few people (`CloseUpPeople`, OT3-2578), one swap a frame. A guard in full armour is
  skinned on the CPU today, so each would cost about 1.7 times the skinning. In the WebGPU rebuild (step 3) that is the
  GPU's work, and a level is one more index range on the same vertices, or a mesh of its own: the maker gives both.
- A finer surface that lies inside the old one gets dark patches from the old one's shadow. The shadow has to be cast
  by the same shape.

## Tried and dropped

- Hard edges from 60 degrees: six-sided grips came out faceted. From 100: blades without a bevel.
- The line of the bevel from 28 degrees: facets on grips again.
- Halving diagonals by their own tilt only: a square post swelled between straight edges (`dropPillows`).
- A second halving for armour and creatures: about twice the triangles again for next to nothing.
