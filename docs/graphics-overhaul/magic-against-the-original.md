# Magic beside the original (pass 338, OT3-1065)

> **Rebuild (pass 328): unchanged.** The three faults below are in the engine, not in the renderer; the mends go with it.

**Priority: P2** for section 1, **P2** for section 2 (frames, not looks), **P3** for section 3. Read in the code, and computed from
the retail meshes. **Nobody has a picture of magic on any tier**, so nothing here has been seen. Older notes that still stand:
[`archive/effects-spells-in-depth.md`](archive/effects-spells-in-depth.md) (what a cast is made of),
[`effects-night-eye-light-spell-vision.md`](effects-night-eye-light-spell-vision.md),
[`actors-translucency-invisibility-chameleon-ghosts.md`](actors-translucency-invisibility-chameleon-ghosts.md).

## 1. Too bright: the flat shapes of a spell (OT3-2749, draft)

- **What the player sees:** the rings, flashes and glows of hits, areas, shields and casts are up to twice as bright as their
  texture, so their colour shifts: orange fire turns yellow, blue frost nearly white. The same on every tier and both renderers.
- **Why:** the original stops the light on a surface at 1. The web build does that for particles only (OT3-1188). An effect gets a
  white light of its own, and its material shines by itself: 1 + 1, and the sun on top.
- **How much (computed):** the 55 effect meshes have 239 flat shapes and 115 particle shapes. 140 of the 239 get 1.9 times their
  texture or more, by day and night and indoors; at noon all 239 are over 1. Average colour of the texture, and what is drawn:

  | effect | texture | drawn now | drawn at noon |
  |---|---|---|---|
  | fire, area and shield | 176, 81, 0 | 255, 161, 0 | 255, 202, 0 |
  | levitate | 160, 85, 156 | 240, 153, 240 | - |
  | drain | 228, 162, 67 | 255, 237, 124 | - |
  | frost blast | 152, 202, 237 | 250, 254, 254 | - |

  The filmic curve and bloom of mid and high are not in these numbers. The curve leaves everything below 0.88 as it is, so it does not
  bring the colour back.
- **A bolt in flight** is brighter still near its own light, which has 10 / distance and nothing to stop it.
- **The mend:** the value that already stops the light outdoors (`webDayCap` 2) is set on the effect itself. No shader bake.
  One value per live effect, no cost worth measuring. Switch: `[Shaders] web particle clamp`, the particles' own.
- **The picture that proves it:** a fire area spell and a fire shield, at noon and in a dark room, before and after. `?pclamp=0`
  brings the old look back on WebGL2 only: that switch also changes the particle shader, which has no WebGPU version.

## 2. Every glowing thing loads the same 32 pictures again (OT3-2750, draft)

The shimmer of enchanted things is a film of 32 pictures, 16 a second. Each glowing item, cast glow and enchanted arrow makes 32
textures of its own from them. In the first 2 s after an item comes into view a new one goes to the graphics card every 1/16 s.
200 people with 6 glowing pieces each would be 38,400 textures (computed); 699 of the 3,041 people in the game's own data wear
something enchanted that shows (counted). The mend shares one set. The look does not change. What it saves is not measured.

WebGPU also keeps one group of bindings for each draw and texture, and drops all of them at once above 8,192 (read). Sharing the
textures does not change that count: 20 draws and 24 pictures in 1.5 s are up to 480 groups for each person who casts. Look for
it in a crowd run.

## 3. A cast glow that never ends (OT3-2751, draft)

Switch between first and third person during a cast (about 1.5 s), and the body gets a new root, but the glow's callback stays with the
old one. The glow never counts as finished, so **that character never glows at a cast again**, and the last picture of the film
stays on the new body, where it can hold the shimmer of enchanted pieces still. The same in upstream OpenMW. Read, not reproduced.
The mend ends the glow when the body is replaced.

## 4. Read and in order

- **Order:** 307 of the 311 blended shapes of the effects (without the hidden ones, which section 1 counts) do not write depth, and 262 of 311 only add light, so their order among
  themselves cannot be seen. The exception is the area effect of Mysticism: four shapes that add light and write depth (its own data).
- **Dark squares round an effect:** none to expect. The dark parts of the textures are transparent.
- **Wet ground, generated relief and reflections** do not touch effects: their textures have no material class.
- **Friends' bolts** land with their hit and area effect; **shields** and other lasting effects run as loops on friends and stop
  with the spell; what was running before one arrived: OT3-2714, merged.
- **Invisible and see-through people:** as in the older note. New: they write depth, so on mid and high contact shadow, soft
  corners and sunbeams may show their outline although they are drawn at 5 % (OT3-2752, after the release).

## 5. Known differences that stay

- With enchanted gear on, a cast colours only the last glowing piece, not the body (upstream does the same).
- A Light spell brightens without shape and has no limit indoors; many in one room add up (LS1 in the older note).
- Hits and area bursts have no light of their own, as in the original. Their flat shapes cut hard where they meet the floor (S3).

Tools: `fxtex.py`, `bright.py` in `~/opentes3-work/gfx-diffs-combined/tools-pass338/`.
