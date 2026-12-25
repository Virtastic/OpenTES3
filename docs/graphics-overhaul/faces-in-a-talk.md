# Faces and hands in a talk (pass 348)

OT3-1065, notes only, 2026-12-23, 15:15 UTC. What our light does to the person one talks to, about 100 units (1.4 m) away. Original textures and meshes only. It adds to [`people-up-close.md`](people-up-close.md), which looked at rooms, races, armour and torches; this one adds night, the new shades and two faces from real pictures.

**In short**

- **A face in a talk is nowhere worse than in the original, with one exception that is known:** a person who holds a torch indoors has a burnt-out face, on every tier. The mend is built and off: `?peoplecap=1` (OT3-2871). **I recommend switching it on for Christmas**, after one look at the pair `peoplecap`.
- **What is new for Christmas does no harm to faces:** soft shade in corners takes 2 to 3% of the light at night, contact shadows next to nothing, relief is never made for skin or hair.
- **What one gains** is brightness: eyes and mouth can be read in rooms where the original leaves them in the dark.
- **Next step after Christmas:** a glint in the eyes (K3), for mid and high, under 0.1 ms.

How sure: *measured* = read from pictures of the build `fa9f1157` (22 December). *Computed* = drawn by my host program with our shader's sums; its "original" is the original's formula, not the original program. *Read* = in the code or older notes.

## 1. Two faces from the game (measured)

**Arrille by his candles** (s2145 `room`, 250 units away; red, green, blue of 255):

| | original, as our engine imitates it | low | mid | high |
|---|---|---|---|---|
| forehead | 168, 96, 26 | 217, 136, 49 | 233, 147, 56 | 244, 163, 81 |
| cheek | 154, 84, 26 | 190, 112, 42 | 213, 127, 51 | 201, 115, 42 |
| chin | 89, 47, 13 | 133, 76, 25 | 156, 89, 30 | 144, 83, 28 |

Lighter by a quarter to a half, edges smoother, eyes easier to see. On high the brow is close to full brightness and paler than the rest; still skin, not a white spot. OT3-2898, which came later, keeps such places more golden.

**Ranis Athrys, a Dark Elf with a candle behind her** (s2005 `mages`): grey-green skin stays grey-green. An older note feared that our warm light on skin turns Dark Elves pink. It does not: cheek 66, 72, 61 with it, 65, 70, 57 without (low).

## 2. By day and by night, outdoors (computed)

Mean light on the skin, 1 = full; "spread" = how far the dark side lies below the bright side.

| who, where | original | ours | spread, original and ours | soft shade in corners |
|---|---|---|---|---|
| Wood Elf, noon | .61 | .67 | - | ×0.97 |
| Redguard, noon | .61 | .66 | - | ×0.98 |
| Nord, overcast | .40 | **.67** | - | ×0.93 |
| Wood Elf, night, street lamp | .39 | .40 | 42%, 41% | ×0.98 |
| Redguard, night, large lantern | .25 | .26 | 58%, 57% | ×0.98 |
| Nord, night, small lantern | .25 | .27 | 36%, 42% | ×0.97 |
| High Elf, night, no lamp | .17 | .19 | 34%, 40% | ×0.99 |

- **Night by one lantern:** as in the original, a touch clearer. The dark side stays dark; nothing burns out (0.3% at most).
- **Overcast** is the largest difference: much brighter, and so flatter. The soft shade helps most here: a sixth of the skin (sides of the nose, under the chin, the hairline) loses more than 15%. Low has no such shade and looks flattest. Not worse, but it is where our faces have the least form.
- **Contact shadows** touch 1 to 5% of the skin at noon, on the neck and under the hair; no dirt on cheeks. Indoors there are none.

## 3. Point by point

| what | what we do | against the original | next step, cost |
|---|---|---|---|
| Dark side of a face | a little warm light past the edge, on every tier | equal or slightly softer | none needed |
| Seam at the neck | nothing | the same: it is in the textures (the face is paler than the chest) and in the hard edges of the meshes | one smooth normal across the seam, made at load; with the engine rebuild |
| Hair and beards | solid pieces with hard edges in 281 of 306 shapes; edges smoothed after the scene | equal; on high smoother (`smaa`, not seen yet) | the soft rim meant for leaves would help here too, but only the 25 see-through shapes |
| Angular heads | light worked out for each picture point | the shading is smoother, the outline as angular as ever: 505 triangles a head | rounder heads (K4): 2 to 4 picture points at 2 m, a large piece of work; last |
| Teeth and eyes | painted into the skin, so lit like skin | the same, but better to see in dark rooms | **glint in the eye (K3)**: the eyelid's movement tells where the eyes are. Mid and high, under 0.1 ms, low nothing; engine and shader bake |
| Armour next to skin | metal catches the light on mid and high; skin has no shine | better: they look like two materials | none |
| Clothes | relief from the texture (high; half size on mid), never on skin or hair (read: class `none` in `materials.yaml`) | more to see up close; its calmer version is not seen yet | wait for the pictures |
| Hands | lit like the face | equal, except with a torch | `peoplecap` |
| The figure in the inventory | the original's one white light, no shade, no shadows | in order without a torch (.75 to .78 against .67 to .70); **with a torch 71 to 82% of the skin burnt out**, 0 to 8% with `peoplecap`. On WebGPU it was missing altogether, mended (OT3-3074), not seen yet | `peoplecap`; s1011 shows the mend |

## 4. The torch, once more

A quarter to a half of the skin at full brightness, in the original nothing (table in `people-up-close.md`). In the game a friend, a guard of a dark mine or one's own hand has it. **Cost of the mend: none** on any tier; without a torch faces change by 0.02 at most. The way back is the same switch. What is missing is only a picture, because it has never run in the game.

## 5. Pictures

**There already:** `~/opentes3-work/pictures-for-you/retail-vs-ours/pair-room.png` (Arrille, four columns) and s2005 `mages` in `~/opentes3-work/logs/rc-fa9f1157/looks-light/` (Ranis Athrys). Both from farther away than a talk, both indoors.

**For the evening, in this order:**

1. The pair `peoplecap` of s2005: `S2005_LOOKS=peoplecap`. It answers the only open question. Two starts of the game, so more than two minutes; if s2005 runs anyway, one start more.
2. **One pose more, under two minutes,** in a start that is made anyway: a view beside `arrille-brace` in `MESH_STOPS`, one picture without a pair. Same room and door as `arrille`, `stand: { x: -240, y: -86, z: 129 }`, `yaw: -174`, `pitch: 0`: in front of the counter, 170 units from his face, the distance of a talk. The point is from the room's own path grid; whether something stands in the way, only the picture shows. Look at: the brow (a white spot?), the eyes, the edge of hair and collar.

Not looked at: a talk in rain or an ash storm, a friend's face while they speak.
