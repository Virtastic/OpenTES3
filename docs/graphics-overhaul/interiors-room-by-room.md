# Interiors, kind by kind: what is flat, and two looks (2026-12-23)

OT3-1065, with code: `?roomshape=1` (OT3-2791) and `?lavalight=1` (OT3-2792), **both off until the maintainer has seen a picture**. Original textures and meshes, no added pass.
**How sure.** *Seen*: in pictures of the game. *Counted*: from the retail files. *Computed*: drawn by a host program with our light sums, the room's real meshes, textures and lamps
(no shadows, normal maps, bloom or exposure). *Read*: in the code. **Neither look has run in the game.**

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
- **Where one sees it without being told: tombs and Dwemer ruins.** Elsewhere it is slight. Computed for every standing place and eight directions a room, the spread of the change in brightness (levels of 255, the middle view):

| tombs (3) | Nchuleft, Mzuleft | Arkngthand | mines, caves (5) | shrines (2) | sewer | stronghold | one Telvanni tower |
|---|---|---|---|---|---|---|---|
| 6.3 to 6.4 | 6.1, 5.8 | 3.4 | 1.4 to 5.0 | 2.3, 3.8 | 3.4 | 3.0 | 0.9 |

## 3. The look: lava lights the rock around it (`?lavalight=1`, OT3-2792)

The game hangs its own lights without a model over lava: 141 of them indoors, in 47 rooms (counted). Since OT3-1171 every such light has a constant falloff term of 1, so that sea glow and mushrooms do not blind. A third of the way out that is **half of the original's light**, and unlike a lamp it
gives no bounce. In the lifted ambient the walls beside a pool are then grey; in the original they are red (computed). With the look these lights have a constant of 0.3 (0.77 of the original a third of the way out, 0.9 of it at the radius), a lamp's reach (1.75 of the record) and a lamp's bounce.

- **How it looks (computed):** clearly redder walls in Assemanu and Shushishi, a small change in Subdun and Maran-Adon, hardly any in Berandas. The crust right under a light gets brighter: to be judged on low, which has no display curve.
- **Cost:** nothing in a room without such a light. In those 47 rooms no light more, but each reaches more things: a few more light sums on the surfaces between one and 1.75 times its radius, on every tier. **Not measured.** No shader, no pass, no WebGPU key.
- Only indoors. Other red lights over lava (`red_1000` and the like) stay as they are: they hang in rooms without lava too.

## 4. Pictures to take

s2005 with `S2005_LOOKS=roomshape`: Salothan and Norvayn Ancestral Tomb, Mzuleft; two boots, 37 minutes. The nearest creature or spawn point is at least 1,045 units from each camera (counted).
`S2005_LOOKS=lavalight`: Subdun (small change) and Assemanu (clear change); two boots, one of them shared. The nearest spawn point in Assemanu is 1,093 units away: if something walks into the picture, take Subdun's.
**What to ask of them:** do corners and round rock stand out, is the picture as bright as before, above all: is a side turned from the light too dark to play in?

## 5. Looked at and left alone

- **Glowing mushrooms, pods, Sixth House pieces, Dwemer lights:** with two exceptions each has a light within 800 units (counted). Nothing to add.
- **A lamp over every lava pool no light reaches** (76 planes in 26 rooms, counted): in the 14 rooms checked 29 of 58 cannot be seen from anywhere on the path grid within 2,500 units, and by the others it is a faint blush (computed). Not worth more lights.
- **Wet cave rock:** the wet term of the material classes on cave floors gives orange smears under lamps (computed). It needs a texture that says where the water is.
- **A softer second light from above** instead of the directional one: weaker shape (computed).
- **Dust in a beam:** windows inside do not glow in the original, so there is no beam. Halos round lamps are a pass or a shader more; after the rebuild of the WebGPU engine.
- **The pale end of long rooms:** OT3-2729, merged.
