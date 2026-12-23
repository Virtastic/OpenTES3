# Interiors, kind by kind: what is flat, and one look for dark rooms (2026-12-23)

OT3-1065, with code: `?roomshape=1` (OT3-2791), **off until the maintainer has seen a picture**. Original textures and meshes, no added pass.
**How sure.** *Seen*: in pictures of the game. *Counted*: from the retail files. *Computed*: drawn by a host program with our light sums, the room's real meshes, textures and lamps
(no shadows, normal maps, bloom or exposure). *Read*: in the code. **It has not run in the game.**

## 1. Room by room

There are pictures of only four rooms: Arrille's, the Balmora Mages Guild, the Foreign Quarter waistworks, the Arena Pit. **No picture of a cave, tomb, Dwemer ruin, shrine or stronghold exists**; those verdicts are computed.
Medians: the recorded ambient light, the share of rooms under our minimum of 0.25, the recorded light with a direction (all as luminance, counted).

| kind | rooms | ambient | under 0.25 | direction | verdict |
|---|---|---|---|---|---|
| Caves, mines | 230 | 0.06 | 100% | 0.10 | The original is nearly black away from a lamp. Ours is readable and **evenly grey**: pillars and round walls have no lit side (computed) |
| Ancestral tombs | 281 | 0.18 | 95% | 0.17 | The same, and it **loses the warm light** the darkest ones were recorded with: ledges and corners melt together (computed) |
| Dwemer ruins | 56 | 0.04 | 98% | 0.08 | Grey. The metal has its shine from the material classes (computed) |
| Daedric shrines | 57 | 0.06 | 100% | 0.10 | Carving hardly stands out of the wall (computed) |
| Strongholds | 43 | 0.06 | 97% | 0.09 | Masonry flat, posts stand out only by colour (computed) |
| Sewers | 25 | 0.10 | 100% | 0.10 | Grey; little to gain, few lamps (computed) |
| Telvanni towers | 74 | 0.20 | 95% | 0.18 | Slightly flat. Glowing pods all have a light by them (counted) |
| Vivec cantons | 10 | 0.22 | 100% | 0.18 | Walls close to flat; the far end is pale in the room's own fog (seen) |
| Taverns, houses, guilds | about 270 | 0.25 | about half | 0.18 | In order: same mood as the original, corners readable, metal shines (seen) |

**One cause for all the dark ones (*read*, `configureAmbient`).** The page lifts a room's ambient light to 0.25 so that nobody plays in black. The cell's light with a direction stays as recorded. A cave had ambient to direction 1 : 1.7; it has 1 : 0.4 now.

## 2. The look: a dark room keeps its shape (`?roomshape=1`, OT3-2791)

Part of the lift goes to the light with a direction. A wall takes a quarter of that light on average over all directions, so what the ambient gives up comes back fourfold there, and **the room stays as bright on average**. The ambient keeps at least 0.7 of the lift, and
the directional light is not raised above 0.5, so a wall turned away stays readable and nothing glares. In numbers: an ordinary cave 0.25 and 0.10 become 0.19 and 0.33; the darkest tombs 0.25 and 0.08 become 0.18 and 0.38; an ordinary Telvanni room 0.25 and 0.18 become 0.24 and 0.22.

- **Highlights** keep the recorded light, and **metal mirrors the whole room as before**.
- **Rooms at 0.25 or more, and the 58 dark rooms with no light of a direction, do not change.** About 550 of 1,323 rooms change by more than a tenth (counted).
- **People's shadows indoors get darker**, since they shade only that light: in a cave from about a fifth of the light on the floor to about half, away from lamps (computed).
- **Cost: 0 on every tier and both renderers** (read): two colours worked out when a cell loads. No shader, no pass, no WebGPU key, no memory.
- Where it shows most: tombs, strongholds, caves with pillars. Least: sewers, Telvanni towers.

## 3. Pictures to take

s2005 with `S2005_LOOKS=roomshape`: Salothan Ancestral Tomb, Vansunalit Egg Mine, Ashunartes' shrine, Arkngthand; two boots. The nearest creature or spawn point is at least 1,525 units from each camera (counted).
**What to ask of them:** do corners and round rock stand out, is the picture as bright as before, is a side turned from the light too dark?

## 4. Looked at and left alone

- **Glowing mushrooms, pods, Sixth House pieces, Dwemer lights:** with two exceptions each has a light within 800 units (counted). Nothing to add.
- **A lamp over every lava pool no light reaches** (76 planes in 26 rooms, counted): about half of those pools cannot be seen from anywhere people walk, and by the others it is a faint blush (computed). Not worth more lights.
- **Wet cave rock:** the wet term of the material classes on cave floors gives orange smears under lamps (computed). It needs a texture that says where the water is.
- **A softer second light from above** instead of the directional one: weaker shape (computed).
- **Dust in a beam:** windows inside do not glow in the original, so there is no beam. Halos round lamps are a pass or a shader more; after the rebuild of the WebGPU engine.
- **The pale end of long rooms:** OT3-2729, merged.
