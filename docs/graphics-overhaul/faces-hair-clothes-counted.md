# Faces, hair, clothes and armour: how they are really drawn (pass 338, OT3-1065)

> **Rebuild (pass 328): easier, step 3.** Nearly everything a person wears is solid, so it needs no sorting there.

**Priority: P3.** Counted in the retail meshes and read in the code; no picture at conversation distance was taken.

| | meshes | solid shapes | blended | meshes with two or more blended shapes |
|---|---|---|---|---|
| hair | 157 | 281 | 25, in 17 meshes | 5 |
| heads | 160 | 160 | 0 | 0 |
| skin | 218 | 465 | 1 | 0 |
| clothes | 649 | 1,209 | 3 | 1 |
| armour | 509 | 1,595 | 8, in 7 meshes | 1 |

- **Hair is solid.** Older notes speak of hair cards with cut-out or see-through edges; the game's own hair is not made that way.
  So there is no order to get wrong, except on 17 meshes, several of them Argonian. They write depth, as in the original's data.
  Smoother hair edges come from smoothing the whole picture, not from anything done to hair.
- **What is put on over what** is upstream's code, unchanged by us: a helmet takes the hair off; a robe hides chest, arms, legs and
  skirt, and leaves shoulder plates, gloves and boots to be seen; beast races keep their own skeleton and tail.
- **Vampires** get the vampire head of their race, and **werewolves** their own body; both on friends too, where the look
  travels with the appearance (read).
- **Our own addition:** a soft light on skin (`skin` on every tier). It takes the head and the bare parts alike, so it makes no seam at
  neck or wrist. It also treats a werewolf's fur and the scales and fur of the beast races as skin. Look at those first when there are pictures.
  (Computed since, all ten races: no seam, and fur and scales are fine, [`people-up-close.md`](people-up-close.md). No werewolf yet.)
- **The inventory figure** has the same parts and its own light; what differed there was mended in OT3-2450 and OT3-2527.

**The pictures that are missing:** a friend at conversation distance in a robe over armour, with a helmet, an Argonian with feathers,
a Khajiit, a vampire and a werewolf, each beside the inventory figure.

Tool: `bodies.py` in `~/opentes3-work/gfx-diffs-combined/tools-pass338/`.
