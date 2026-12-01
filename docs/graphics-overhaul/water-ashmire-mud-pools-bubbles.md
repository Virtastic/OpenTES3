# Ashmire mud pools and the grotto bubbles (OT3-1065, pass 39)

**Priority: P3** (MP1-MP4). Realism track, small items, next to `water-ripples-wakes-splashes.md`,
`water-falls-fountains-mist.md` (UV-scrolled families), `particles-soft-fade-size-eye.md`, `materials-pbr-lite.md` (the
material class table) and `effects-forcefields-ghostfence-akulakhan-crater.md` (FF2's shader-time scroll). Notes only.
Measured on the retail masters and BSAs (read-only) with scratch readers that are not in the repo. No run.

Answers the queue's "the ashmire bubbles (`terrain_ashmire_01`, 78 placements) and the 94 interior `active_bubbles00`".

## What the files hold

### The ashmire (`x\terrain_ashmire_01.nif`)

- **78 placements** of the ACTI `terrain_ashmire_02` (the STAT `terrain_ashmire_01` with the same mesh is never placed):
  Ashlands 52, Bitter Coast 20, Sheogorad 3, West Gash 3. Heights 77-2,077 units, median 784: these are inland mud pools,
  not sea.
- **The mud surface** is one flat quad pair, 469 x 344 units, material named "palace water" (copied from Vivec's palace
  water: its node is still called `Ex_Vivec_P_water_01`). Texture `Tx_ashmire_01`: 256 x 256 DXT1, nearly black
  (mean RGB 34, 30, 30), **opaque, lit, matte**. An `NiUVController` scrolls `v` by -1 every 50 s, so the mud **flows**
  steadily one way at about 7 units a second, like a slow river, in every pool.
- **The rim** is two vertex-coloured shapes in `Tx_ashland_rock_03` (294 + 32 triangles).
- **The bubbles** (`Blizzard`, `tx_ashmire_bubble_01`: 64 x 64 DXT3, a grey ring, mean alpha 0.14; alpha-blended, lit;
  size 15; 48/s, life 2 s +-0.33; cap 96). The emitter sits **17 units under the opaque mud**. Each bubble is shot
  *down* at 75 +-19 units/s and pushed back up by an `NiGravity` of 90, so it sinks about 31 units, rises, and breaks the
  surface only at about 1.85 s (at the mean speed; 1.6-2.2 s across the speed spread). `NiParticleGrowFade` grows it over 1.17 s with no fade, so it vanishes at once when its
  life ends. Result: **the bubbles whose life ends first (the slow ones, and the short end of the life spread) never surface**, and the rest show for
  0.1-0.5 s, then blink out. The look is "something winks on the mud", not a bubble swelling and bursting.
- Beyond the active grid the paged copy has no bubbles and no scroll (`objectpaging.cpp` strips callbacks and particle
  systems, as in the force-field note). That is fine for a 7 m pool.

### The grotto bubbles (`f\active_bubbles00.nif`)

- **94 placements**, all inside: Mudan Grotto 18, Dun-Ahhe 11, Eluba-Addon Grotto 10, Koal Cave 7, Zalkin Grotto 7, and
  the other underwater grottos.
- One system: 2.3/s, life 4.33 s, cap 15 (about 10 alive), size 5, rising at 30 units/s (130 units, 1.9 m), world space,
  grow over 6.7 s and fade over 0.07 s. Texture `tx_alpha_bubble00`: 32 x 32 DXT3, teal (51, 113, 111), alpha-blended
  and **lit**. Underwater in a dark grotto that makes them dim teal dots.
- **A visible box.** The mesh also holds `Box01`: an 8 x 8 x 8 unit cube, 32 units below the origin, untextured, with a
  **magenta material** (0.88, 0.35, 0.78), not hidden and not named as an editor marker, so the loader draws it. Whether
  a player sees it depends on how deep each placement sits in the floor. The placement origins are not checked against
  the grotto floors here. It needs one frame per grotto to confirm.

## What goes wrong for realism

1. **Flowing mud.** Volcanic mud pools do not flow. They heave and bubble in place.
2. **Matte black mud.** Wet mud is one of the glossiest surfaces in a landscape: it reflects the sky and the sun in a
   soft highlight. A matte near-black quad reads as a hole.
3. **Winking bubbles.** Real mud bubbles swell as domes, burst, and leave a ring that spreads and settles.
4. **Dim grotto bubbles.** Air bubbles in water catch light (a bright rim from total internal reflection), so they read
   brighter than the water around them even in a dim cave.

## Improvements

- **MP1 (P3): stop the flow.** For the ashmire surface, replace the one-way scroll with two slow, opposed offsets of
  the same texture, mixed 50/50 (a heave, not a current): `uv + 0.02 * vec2(sin(t * 0.21), cos(t * 0.17))` and its
  mirror. It uses FF2's shader-time scroll path, keyed by the mesh fix list.
- **MP2 (P3): wet gloss.** Give the mud surface the `materials-pbr-lite.md` class "wet": specular colour 0.25,
  shininess 64, plus the sky reflection term when R5's gloss path exists. Keep the albedo as it is. The highlight is
  what tells a player it is wet.
- **MP3 (P3): bubbles that swell and burst.** In the mesh fix list, move the emitter up to 2 units under the surface,
  emit straight up at 10 units/s with no gravity, grow over the whole life, and fade over the last 0.15 s. Every bubble
  then surfaces, swells and pops. With `water-ripples-wakes-splashes.md`'s ripple path, add a ring at each death (the
  same ring drawn on water) for the burst.
- **MP4 (P3): grotto bubbles.** Make `tx_alpha_bubble00` bubbles partly self-lit (the census's `g = 0.5` class: half
  emissive) so they stay visible in dark water, and drop `Box01` in the mesh fix list once one grotto frame shows it.

## Risks

- **Look:** small, local, Morrowind's own textures. MP1 and MP3 change the motion, not the art.
- **Browser and multiplayer:** none. These are client-only visuals; no collision changes (`RootCollisionNode` is
  separate).
- **Licence:** none.

## HOW-TO

1. **Mesh fixes.** In `openmw/files/data/meshfixes/meshfixes.yaml`, add entries for `meshes/x/terrain_ashmire_01.nif` and
   `meshes/f/active_bubbles00.nif`, keyed by their retail hashes. Add three fix kinds to
   `components/nif/meshfixes.{hpp,cpp}` (shared with the force-field note's `material:`):
   `material: {class: wet|mud-heave|glint}`, `particles: {shape, emitter_offset, speed, gravity, grow, fade}` (writes the
   `NiParticleSystemController`, `NiGravity` and `NiParticleGrowFade` fields before `nifloader.cpp` reads them), and
   `hide: <shape name>` (sets the hidden flag on `Box01`).
2. **Shader.** `objects.vert`: under a `mudHeave` define, use the two-offset UV and pass both coordinates. `objects.frag`
   samples the texture twice and averages. The "wet" class sets specular colour and shininess from uniforms in the
   existing lit path. "glint" adds `emissive = 0.5 * diffuse` for particles. Mirror both in the twin shader tree and add
   the defines to `wasm-build/webgpu/permutations.mjs`.
3. **Tests.** `apps/components_tests/nif/testmeshfixes.cpp`: each new fix kind parses, applies by hash, and is skipped on
   a wrong hash. A unit test of MP3's numbers: with the emitter at -2 and speed 10 up, every bubble with life 1.67 s or
   more reaches the surface.
4. **Prove it** (engine rebake: the yaml and the shaders are baked into `openmw.data`). Add s1280 poses: an Ashlands
   ashmire at noon from 3 m (8 frames over 4 s) and Mudan Grotto underwater (4 frames). Read: on the mud, the frame
   difference shows motion in place (no net drift of the texture's centroid over 4 s), a specular peak on the mud at
   noon, and bubbles visible in at least 6 of 8 frames. In the grotto: no magenta pixels, and the bubbles brighter than
   the surrounding water.

**Cost per tier:** negligible on every tier: 78 pools x 96 particles at most, only in the active grid; one extra texture
fetch on a 7 m quad; no download. Effort: about 2 days with the fix kinds (1 day if the force-field note's
`material:` kind lands first). Each needs an engine rebake.
