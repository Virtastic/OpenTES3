# Fire: candle, lamp, torch and brazier flames (the look)

OT3-1065 research note, pass 23 (2026-12-01). Notes only. The cost of torch particles is OT3-1144; this note is
about how the flames look. Everything below was read from the retail ESMs and BSAs (scratch readers, pure Python,
nothing in the repo) and from the engine source on `OpenTES3`; one existing frame was measured (release 2c's
`drawup/webgl2-balmora-mages-night.png`).

## What the game has

- **676 `LIGH` records, 21,758 placements.** 16,631 have a model, and 13,742 of those (83%) carry particle flames
  and/or smoke. Only 731 of the modelled lights stand outdoors (237 of them `light_de_streetlight_01`, which has no
  particles), so fire is an **interior** subject: 13,451 of the 13,742 flame placements are inside.
- **Flags:** 13,803 placements carry the Fire flag (`0x10`); the light animates on 18,693 (FlickerSlow 14,610,
  PulseSlow 3,564, Flicker 513, Pulse 6). Fire lights are amber: 10,630 of the 13,803 are `(1, 0.6, 0.2)` relative,
  between a candle's 1,900 K and a lamp's 2,700 K. Radius p50 128 units (p75 256). Keep all of this.
- **Flame size classes** (largest particle in the model, by placement):

  | class | placements | examples |
  |---|---|---|
  | candle flames, 2-2.5 units | 8,011 | `light_com_candle_*`, `light_de_lamp_*`, `light_de_candle_*` |
  | torch and sconce flames, 5-12.5 units | 4,172 | `light_tikitorch00` (1,457), `light_sconce10` (956), `light_sconce00` (701), `light_torch10` (432) |
  | 14-25 units | 420 | `light_velothi_brazier` |
  | braziers and fire pits, 35-50 units | 1,139 | `light_dae_brazier00` (363), `light_fire` (234), `light_6th_brazier` (109), `light_pitfire00` (92) |

- **How a flame is made:** `NiRotatingParticles` systems under `NiBSParticleNode`s, one to eight per model (three on a
  tiki torch: sparks, fire, smoke). A candle flame is 18 particles of 2.5 units born at 34 a second, living 0.67 s,
  rising at 5.2 units a second: a teardrop about 2.5 wide and 5 tall. A tiki torch's fire is 5-6 particles of 6-12.5
  units. Textures are 64 x 64 DXT3: `tx_firealpha01` (6,775 placements; alpha-weighted colour 255,225,119),
  `tx_firealpha10` (5,522; darker, 102,60,38), `tx_firealpha02` (846), sparks `tx_firespark00` (3,887), smoke
  `tx_smokealpha00` (5,459; grey 163, alpha at most 85).
- **Blending:** the flames are additive (`NiAlphaProperty` flags 13: src alpha, one) on 12,778 placements; smoke is
  ordinary alpha blending (flags 237). Some candle models (`light_com_candle_13`) blend their flames normally.
- **Materials:** the flame shapes have emissive 1 and diffuse 1; smoke has emissive 0. In the original, which lit
  vertices with Direct3D's fixed function and clamped the result to 0..1, a flame therefore showed **exactly its
  texture colour** whatever light fell on it, and smoke showed at most its texture's grey.
- **No flipbooks, no glow shapes:** no light model uses a `NiFlipController`; a halo texture appears on only 73
  placements (`vfx_firelight` 61, `tx_fireglow` 12).

## What the web build does to them

### 1. Flames are lit by their own light, without a clamp (the colour is lost)

- The page sets `particle point lighting = true` (so smoke is not a black quad) and `clamp lighting = false` (the
  "modern look" switch, `play/index.html` around line 3229).
- Particles are lit per vertex (`forcePPL = 0` for particle systems, `components/shader/shadervisitor.cpp:780`), in
  `files/shaders/compatibility/objects.vert` (lines 163-190): `diffuse * pointDiffuse + ambient * (...) + emission`,
  then `clampLighting`, which with `@clamp` 0 is only `max(x, 0)`.
- The flame sits within 0-10 units of its own `AttachLight` (candle 13: light at z 9, flames at the three candle
  tips; tiki torch: light at z 17.7, fire emitter at z 6.7), so its own light reaches it at `r/(3d)`: 4-28x for a
  128-unit light. Particle normals are a fixed `(0.3, 0.3, 0.3)` in the system's space
  (`components/nifosg/particle.cpp:107-118`), so the lambert term is positive on one side of each flame in a fixed
  world direction, not toward the viewer.
- Result: on the lit side the flame's lighting multiplier is far above 1, red and green clip, and the painted
  gradient (orange edge, yellow core) flattens to a yellow-white blob; the other side keeps the texture. Smoke within
  about 10 units of a flame is lit 4-8x and goes white instead of grey. The light's flicker (FlickerSlow on most fire
  lights) also flickers the flame's own colour where it is not already clipped.
- **The frame agrees but does not prove it alone:** the Balmora Mages Guild night frame's lamp flame has 64 bright
  pixels, 22 of them clipped to R 255 / G 200 or more (top values `255,255,102-213`), where the texture's own
  brightest premultiplied texel is `238,231,168`. Overlapping additive particles also clip, as they did in the
  original, so the A/B in the how-to (`?clamplight=1`, which already exists) settles how much is the lighting.

### 2. Candle flames shrink below a pixel across a room

- At 1080p and the default 60-degree vertical field of view a unit at distance d covers `935/d` pixels, so a 2.5-unit
  flame is 4.7 px wide at 500 units, 2.3 px at 1,000, 1.2 px at 2,000 and 0.8 px at 3,000.
- Interiors are big enough for that: over 839 interiors with two or more candle-class flames (7,775 candles), the
  farthest other candle in the same cell is p50 1,617 units, p70 2,598, p90 4,504; 40% of candles have another candle
  more than 2,000 units away.
- So in a hall the far candles are 1-2 px specks that crawl and twinkle as their particles move, and the edge AA pass
  (OT3-1068) will soften them further. In life a candle across a dark hall is the brightest point in view and has a
  small glare halo; the light it casts is out of range by then (radius 128-256), so the flame is the only cue left.

### 3. No glow, no heat

- Nothing glows around a flame: no halo shapes, no bloom on any tier yet (OT3-1107 is P3, high only), and the scene is
  8-bit until OT3-1110, so a flame can never be brighter than white.
- Braziers and fire pits (1,139 placements, flames of 35-50 units) have no heat shimmer above them; the distortion bin
  for that exists and is proven (s1020, `effects-spells-in-depth.md` S7).

## Improvements

### FL1 (P1): flames as emitters, not receivers (vanilla's clamp, back for particles only)

Particles keep `particle point lighting` (lit smoke), but their vertex lighting is clamped to 0..1 again, as the
original did. A flame (emissive 1) then shows exactly its texture, as in vanilla, from every side; smoke is lit up to
its own grey. Nothing else changes: `clamp lighting = false` stays for everything that is not a particle. With
OT3-1110 the clamp becomes the HDR gain of FL4.

### FL2 (P2): a minimum on-screen size for small flames, with the light kept constant

The phone-wire technique (Emil Persson, "Phone-wire AA", 2011: a published idea, no code to port): when a flame
system's largest particle would cover fewer than N pixels, scale the system about its centre up to N pixels and divide
its alpha by the square of the scale, so its total light on screen stays the same and it stops flickering in and out
of the pixel grid. Candles across a hall become steady 1.5-px points of the right brightness instead of crawling
specks. N per tier: low 1.0, mid 1.25, high 1.5.

### FL3 (P2): a small glare halo on fire lights (look call on the strength)

One instanced draw of soft additive sprites, one per visible light with the Fire flag (`0x10`), at the light's
position: radius 6 px on screen plus 8 world units, intensity 0.12 (low, mid) of the light's colour times its current
flicker, occluded by a 3 x 3 sample of the opaque depth at the centre (behind a pillar, no halo; half hidden, half
strength). This is what an eye or a camera sees around a flame in the dark, and it gives far candles (FL2) their
presence. On high, once OT3-1107's bloom exists, the halo is replaced by bloom (never both). The strength is the
maintainer's look call; it is a world effect, not HUD (the clean-HUD rule is untouched).

### FL4 (P2, with OT3-1110): flames above white

In the RGBA16F scene the clamp of FL1 becomes a gain: emissive particle lighting is `tex * 2.5` (candles and torches)
and `tex * 3` for the cores of braziers, so the tone curve rolls them off from yellow-white into orange instead of
clipping, and bloom (OT3-1107, high) and eye adaptation (OT3-1109) have real values to work on. The same rule as lava's
L1 (`lava-molten-glow-heat.md`), with the shoulder of `fog-exterior-aerial-weather.md` E4.

### FL5 (P3): heat shimmer over braziers and fire pits (high only)

The 1,139 placements with 35-50-unit flames get the S7 distortion (strength 0.04-0.06, a scrolling noise, above the
flame only, faded out by 1,500 units), through the mesh-fix list as in S7. Torches and candles get none (too small to
read).

### FL6 (P3): the flame breathes with its light

After FL1 the flame no longer flickers with its light at all. A uniform per light-bearing model, `flameFlicker`, set
from the light's current diffuse over its base colour (the `LightController` already computes it each frame), scales
the flame's emissive by `0.9 + 0.1 * flameFlicker`: the room light and the flame then pulse together, by a tenth,
as the original's own timing (FlickerSlow, Pulse) says.

**Not proposed:** simulated or volumetric fire, replacing the flame meshes or textures (a hand-made Morrowind look
that stays), flipbook flames, and per-flame shadows (interior point-light shadows are not Morrowind's look; see
INDEX). The torches' particle cost stays with OT3-1144.

## HOW-TO

### FL1: the particle clamp

1. `openmw/files/shaders/compatibility/objects.vert`, the `!PER_PIXEL_LIGHTING` block (lines 163-190): after the two
   `clampLighting(...)` calls add
   ```glsl
   #if @particle
       // Vanilla clamped vertex lighting to 0..1; a flame (emissive 1) shows its own texture,
       // smoke is lit up to its own grey. OT3-1110 turns this into an HDR gain (FL4).
       shadedLighting = min(shadedLighting, vec3(1.0));
       passLighting = min(passLighting, vec3(1.0));
   #endif
   ```
   `@particle` is already a define (`shadervisitor.cpp:772`), so the WebGPU corpus gets no new permutation (WP2 of
   `renderer-parity-measured-overhaul.md`); regenerate the corpus once since the GLSL text changes.
2. Nothing in `play/index.html` changes; `?clamplight=1` stays the global QA switch.
3. Test, before writing the code: run s1280's `balmora-mages-night` pose twice on the current images, once with
   `?clamplight=1` and once without, and crop the lamp flame at about (505-555, 345-385) as this note did: count the
   pixels with R and G both at 250 or more. With the clamp they should fall to what additive overlap alone gives. Add
   a close pose (2 m from a `light_tikitorch00` in a cave and from a `light_com_candle_13` candelabrum), crop the
   flame and the smoke above it, and record each crop's colour histogram and clipped-pixel share.
4. After the bake: the same crops; flames keep an orange rim and a yellow core from every viewing direction (turn the
   camera around the torch in 90-degree steps: the clipped share must not depend on the direction), smoke reads grey.
5. **Cost:** two `min()` per particle vertex: 0 on every tier. Engine rebake (shader only).

### FL2: the minimum flame size

**January, off, `?farflame=1` (OT3-1195, branch `ot3-jan-next`, not run), in another way than below:** both renderers make a
particle's quad from its size and alpha on the main thread when they draw it, so no shader and no uniform is needed. A
system that shines (blended by its own alpha and added to the picture, or laid over it with emissive 0.9 and more; no alpha test) whose largest particle is under 3
pixels wide is drawn with every particle wider about its own middle, up to 4 times, and its alpha divided by the square
(`nifosg/leastsize.hpp`). At 1080p a candle (5 units wide) begins at about 1,560 units; at 3,840 it is 2.5 times as wide as
now. Nearer than that nothing changes, to the bit. Rain, snow, storms and dark smoke are left out, and so is what is added whole
whatever its alpha (`magic_cast_frost.nif`: it could not be dimmed). The few smokes and steams that shine are taken, but their particles are so large that
it begins only at about 20,000 units. The water's reflection asks
for its own camera. As before, a flame whose whole box is under 3 pixels (30 in the water) is not drawn at all. 3 pixels is one figure for every tier, not three. The original does nothing of the kind: its flames
simply shrink, so this is off until pictures were judged: s2005, `S2005_LOOKS=farflame` (the Redoran council hall, eight
frames of each side; the mages guild as the control). Also to be looked at there: sparks are the smallest particles and
are caught much nearer, from some 600 units on. Cost: a distance and a comparison for each system drawn, one pass more
over the 5 to 20 particles of those far off; not measured. The light in all is the same for a particle by itself, not for a
flame that is burnt out: low cuts off what adds up to more than white, and spread out it is not cut, so a flame 1.6 pixels wide and four times too
bright gives 3.7 times the light it gave; at half of white nothing changes. High's display curve does it more softly. On low the faintest rim of a
sprite rounds to nothing. So low has a pair of its own, `lowfarflame`. The figures of point 4 have no tool yet.

1. `openmw/components/nifosg/particle.cpp`: give `NifOsg::ParticleSystem` a cull callback (or extend the existing
   one) that, for systems whose material has emissive >= 0.9 (flames and sparks, not smoke), computes the eye depth of
   the bound centre `z`, the pixel size `px = maxSize * viewportHeight / (2 * z * tan(fovy / 2))` and the scale
   `s = max(1, minPx / px)`. Write `particleMinScale = vec4(centreInView, s)` into a per-system uniform on the
   system's StateSet (one uniform, set per cull; use the per-view uniform pattern the light-list callback uses so the
   water reflection camera gets its own value).
2. `files/shaders/compatibility/objects.vert`, `#if @particle`: `viewPos.xyz = mix(particleMinScale.xyz,
   viewPos.xyz, particleMinScale.w)` before the projection; `objects.frag`, `#if @particle`:
   `gl_FragData[0].a /= particleMinScale.w * particleMinScale.w`. Default the uniform to `(0, 0, 0, 1)` on the root so
   other particles are untouched.
3. Setting: `[Shaders] web particle min pixels` in `play/index.html`'s settings block (low 1.0, mid 1.25, high 1.5);
   `?pminpx=0` turns it off for QA.
4. Test: a pose in a long candle-lit hall (pick from this note's list: a cell whose candles are 2,000+ units apart,
   for example the Vivec temple halls or Mournhold's Royal Palace), 30 frames at 10 Hz with and without. Measure per
   far candle the frame-to-frame variance of its summed brightness in a 5 x 5 px window: with FL2 it drops (target
   under a quarter of today's); the summed brightness itself stays within 10%. Near flames (scale 1) are bit-for-bit.
5. **Cost:** CPU about 1 us per visible flame system (a few hundred in a big hall: under 0.3 ms on the main thread,
   which is the bound one: measure it in the frame split); GPU none (the covered area grows, but only for systems
   that are 1-2 px). Engine rebake.

### FL3: fire glare halos

1. A new drawable in `openmw/apps/openmw/mwrender/` (`flameglow.cpp`), in the transparent bin after particles: an
   instanced quad per visible light whose `ESM::Light` flags have Fire (`0x10`), from the per-frame light list that
   `SceneUtil::LightManager` already builds (positions, colours, current diffuse). Cap 64 per frame, nearest first.
2. Shader pair `files/shaders/compatibility/flameglow.vert/.frag`: the quad sized `6 px + 8 world units` in screen
   space; the fragment a `exp(-r^2 / 0.18)` falloff times `glowStrength * lightColour * flicker`, multiplied by the
   occlusion: the mean of a 3 x 3 sample of `opaqueDepthTex` around the centre compared with the light's depth
   (soft, no query). Additive blend, no depth write.
3. Settings: `[Shaders] web flame glow = 0.12` on low and mid, `0` on high once OT3-1107 ships (until then 0.12 on high
   too); `?flameglow=N` for the look call. WebGPU: a new pipeline, so a corpus entry (WP2).
4. Test: the far-candle hall of FL2 and the Balmora Mages Guild night pose: halos visible on lit flames, none on a
   flame behind a pillar (place the camera so a pillar hides one), none in daylight exteriors where the light is off
   (`0x20` Off-by-default lights excluded).
5. **Cost:** one draw, at most 64 small quads: under 0.05 ms on the reference iGPU at 1080p, every tier; CPU about
   20 us. Engine rebake.

### FL4: HDR flames (with OT3-1110)

1. When OT3-1110's RGBA16F scene lands, FL1's `min(..., 1.0)` becomes `min(..., vec3(1.0)) * flameGain` for
   particles with emission >= 0.9 (`flameGain` 2.5, 3.0 for the brazier class via the mesh-fix list), smoke stays
   clamped at 1.
2. Test with OT3-1110's tone-curve checks: the flame crops of FL1 show a roll-off from yellow-white to orange, no
   flat clip; the Balmora Mages Guild frame's average brightness away from the flames is unchanged (within 2%).
3. **Cost:** none beyond OT3-1110. Engine rebake.

### FL5: heat shimmer

1. Mesh-fix-list entries (the S7 kind, `effects-spells-in-depth.md` HOW-TO) for the brazier class:
   `light_dae_brazier00`, `light_fire`, `light_fire_nosmoke`, `light_6th_brazier`, `light_pitfire00`,
   `furn_de_firepit_f`, `furn_de_firepit_f_01`, `light_dae_censer`, `light_om_brazier`, `light_logpile10`: a distortion
   quad above the flame, strength 0.05, faded out between 1,000 and 1,500 units.
2. High tier only (`[Shaders] web heat haze = true` on high).
3. Test: s1020's distortion check on a Daedric shrine brazier; the shimmer moves, nothing beyond 1,500 units.
4. **Cost:** the distortion pass only on frames with such a shape near: 0.2-0.4 ms at 1080p on the reference iGPU
   (high only). Engine rebake.

### FL6: the flame breathes with its light

1. `openmw/components/sceneutil/lightcontroller.cpp` already sets the light's diffuse each frame; also write
   `flameFlicker = current / base` (luma) into a uniform on the light-bearing model's root StateSet.
2. `objects.vert`, `#if @particle`: `emissionColor *= 0.9 + 0.1 * flameFlicker` (default 1).
3. Test: 3 s at 30 Hz on a FlickerSlow torch: the flame's summed brightness correlates with the lit wall's (r > 0.8).
4. **Cost:** one uniform per light-bearing model per frame; GPU none. Engine rebake.

### Order and cost per tier

| item | low | mid | high | depends on |
|---|---|---|---|---|
| FL1 particle clamp | 0 | 0 | 0 | the `?clamplight=1` A/B first |
| FL2 min flame size | CPU <0.3 ms in big halls | same | same | FL1 |
| FL3 glare halos | <0.05 ms | <0.05 ms | <0.05 ms, then 0 with bloom | FL2; look call |
| FL4 HDR flames | - | with OT3-1110 | with OT3-1110 | OT3-1110 |
| FL5 heat shimmer | - | - | 0.2-0.4 ms near braziers | S7's fix-list kind |
| FL6 flame breathing | 0 | 0 | 0 | FL1 |

FL1 and FL6 fit bake E of `order-of-work-top10-realism.md` (free realism, every tier), FL2 and FL3 bake E after the
CPU measurement of bake B, FL4 bake D (the tone base), FL5 bake G (high).
