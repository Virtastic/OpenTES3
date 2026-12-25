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

## 5. Vampires, werewolves and creatures (second look, computed)

Drawn the same way, in their idle pose, by daylight and at places where the game puts them. **Nothing to mend, and no new switch.**

- **Creatures by day** (guar, netch, Dremora, ash ghoul, Dagoth Tanis, corprus stalker, golden saint, frost atronach, nix-hound): mean light within .05 of the original on most, .11 brighter on a guar at noon and .19 on a nix-hound in the morning; 0 to 6% burnt out.
- **In their own rooms** (Falasmaryon, Maran-Adon, the Ravel tomb): .27 to .42 where the original has .04 to .10, because of our brighter floor for dark rooms. Nothing burns out.
- **Soft light on hide and armour.** Every creature with red blood gets six tenths of the light meant for skin, also on fur, a Dremora's armour and a golden saint. It adds .02 to .10 and cannot be told apart in the picture. Left alone.
- **Vampires** (Ashmelech, Druscashti): each race's vampire head is one mesh with the eyes painted on, lit like any other head. In order.
- **Werewolf,** as the game shows one (its own head and body on a person): by day .80 against .73, at night .26 against .25, in a dark room .34 against .09. By torchlight it does not burn out. The fur gets the full skin light, which adds .03 to .15 and looks like fur still. The separate creature record `bm_werewolf_default` has two blue bars on its brow, an untextured piece of the model; no indoor cell and no script names it, so nothing was done.
- **A shadow's edge across a face,** with the shadow map's texels, bias and taps modelled instead of an exact shadow: a soft edge, no steps, on every tier. Halving the texel changes nothing one can see.

**A torch held near a creature** (share of the creature burnt out; distance from its head):

| | original | now, high | with `?peoplecap=1`, high |
|---|---|---|---|
| Guar, 70 units | 0% | 20% | 5% |
| Guar, 120 units | 0% | 2% | 0% |
| Frost atronach, bonewalker, 70 units | 0% | 2% | 0% |
| Ash ghoul, Dremora, ascended sleeper, 70 units | 0% | under 1% | 0% |

So the fault of section 1 belongs to the one who holds the torch; on creatures it hardly shows, and the switch covers them as well.

Not looked at: flame and storm atronachs with their particles, ghosts, the netch's see-through parts from below, creatures in motion.

## 6. The figure in the inventory and in the race menu (computed)

The dialogue window has no figure; these two do. They are a scene of their own, with the original's one white light from the front, no shade on the far side, no fog, no weather and no shadows.

- **A fault: a torch in its hand burns it out,** on every tier, worse than in the world: the picture has no curve to soften it. Share of the skin burnt out with the same torch: original 0%; now 71% (High Elf), 82% (Wood Elf), 77% (Nord). The switch of section 1 did not reach the figure.
  With `?peoplecap=1` its light now stops at full light, the original's own rule: 2%, 0% and 8%. One value of one uniform, no shader.
- **Without a torch: in order.** .75 to .78 of full light on skin against .67 to .70 in the original, 0 to 7% burnt out, high and low alike.
- **The lamp colour change (OT3-2898) does not reach it, and need not:** it mends the filmic curve, and this picture has none.
- **A matter of taste:** the world is lifted by a gamma of 1.2 and the figure is not, like all windows; the original lifted neither. Beside a dark room the figure looks brighter than its owner. The same in the original.
