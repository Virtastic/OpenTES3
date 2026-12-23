# People up close, against the original (2026-12-23)

> **Rebuild (pass 328): stays.** Light on people is a uniform and a shader branch; the plan does not replace them.

OT3-1065, with code: `?peoplecap=1` (OT3-2871), **off until the maintainer has seen a picture**. Original textures and meshes, no added pass.
**How sure.** *Computed*: drawn by a host program with our light sums, the real rooms, and people dressed from their own inventory in their standing pose
(no bloom, eye adaptation, contact shadows or generated normal maps, and the flame is not drawn). Its Arrille agrees with the game's picture of him. *Read*: in the code. **The switch has not run in the game.**

## 1. The one fault: a torch in the hand burns out its holder, indoors, on every tier

A carried torch has a radius of 256, and its light falls off with 3 / radius. At the 17 to 30 units between it and the holder's face that is two to three times full light on average (the flicker counted in).
The original stops the sum at 1. We do so outdoors (OT3-1269) and not indoors, on purpose, for walls near lamps; nobody had looked at a person with a torch.

| face, torch in hand, Mages Guild | skin over full light: original | now, high | now, low | with the switch, high |
|---|---|---|---|---|
| High Elf | 0% | 53% | 50% | 14% |
| Redguard | 0% | 33% | 25% | 1% |
| Nord | 0% | 43% | 41% | 27% |
| Khajiit | 0% | 32% | 30% | 10% |

On WebGPU high (with the filmic curve) the skin turns pink-white, on WebGL2 and low yellow-white. The hand and the torch's head go the same way. **Who sees it:** everybody who looks at a friend, a guard
or their own body with a torch in a cave, and it should show in first person too, on the hand (read, not drawn). Since OT3-2669 the guards of dark mines hold theirs lit, so there will be more of it.

**The switch.** `[Shaders] web people cap`: what each body stands on in the world carries its own `webDayCap` of at least 1, one uniform shared by all, so the roll-off that runs outdoors holds for people indoors.
Walls keep their light. No shader change, no WebGPU key, no pass, nothing for low to pay. **Without a torch** faces change by 0.01 to 0.02 of full light: Arrille .55 to .54, the census captain .54 to .53. Outdoors nothing changes.
What stays: a very pale face is still bright on the side of the torch, and iron near the flame keeps its highlight on high.

**Pictures:** s2005 with `S2005_LOOKS=peoplecap`: the Mages Guild with a torch in one's own hand, and Arrille as the control. Two boots, one shared with other looks.

## 2. What is in order (computed)

- **Faces indoors** are lit better than in the original in every room looked at (mean light on skin: Arrille .40 to .55, Elone .20 to .41, Hrisskar .23 to .43, Caius .28 to .39, the census captain .28 to .54). High, WebGL2 and low are nearly the same on people.
- **Noon, morning, overcast, night:** equal to the original or a little brighter; 0 to 2% of the skin burnt out at noon. A torch outdoors is right already.
- **Hands and wrists, neck and shoulders,** all ten races: only the edges the original meshes have. Our soft light on skin covers head and bare parts alike and makes no seam. Fur and scales take it without harm.
- **Armour and cloth:** iron, glass, daedric, bonemold and guard armour match. Shell and scale armour (cephalopod, dreugh, newt, trollbone, dragonscale) counts as steel in `materials.yaml`; drawn as chitin instead, nobody could tell the difference. Left alone.
- **Frills, manes and feathers:** the 24 see-through hair shapes drawn blended and with an alpha test look the same. K5 of [`archive/skin-hair-eyes-heads.md`](archive/skin-hair-eyes-heads.md) is not worth doing for its look.
- **Heads that turn, blinking, lips,** also on friends: read, in order.

## 3. Tried and dropped

A shine on skin and hair: hair flashes in flat patches like plastic, skin hardly changes. Light that wraps around the cheek: no clear gain. Neither was built.

## 4. The plan, after Christmas

1. Seams at neck and shoulder, the hairline and the angular heads need smoother normals or finer meshes made at load; with the rebuild.
2. A glint in the eye, found by the eyelid's motion (K3 there), is the cheapest thing left that makes a face look alive.
3. Walls beside a sconce still burn out (`?lightquad`, row 51 of [`DECISIONS-PENDING.md`](DECISIONS-PENDING.md)): another question than this one.

Not looked at: vampires, werewolves, eyes closer than talking distance, a shadow's edge across a face at the shadow map's real sharpness.
