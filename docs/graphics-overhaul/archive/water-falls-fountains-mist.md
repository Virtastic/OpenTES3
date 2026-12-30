# Waterfalls, fountains and their mist: flowing sheets lit like stone, plunges that leave the water flat, and 6,000 mist particles stepped behind your back

Area: realism track R4 (water) and R5 (generated normal maps), effects, CPU on every tier. Priority: **P1** (WF0: a
normal or specular map the shader adds to a UV-scrolled texture stays still while the colour flows, so R5 (OT3-1157)
would put a frozen relief under every waterfall, lava pool and force field: fix it before or with R5, free), **P2**
(WF1: the waterfall mist steps about 6,000 particles a frame in Vivec whether you look at it or not; WF2: the 105 falls
that end in water stamp no ripples; WF3: no foam where they land; WF4: the sheets are lit like stone, with no sheen),
**P3** (WF5: the water does not speed up as it falls; WF6: the paged falls beyond the active grid, a check; WF7: the
air behind a fall does not shimmer, high only). Researched 2026-12-01 (thirty-second standing agent, pass 35): code
on `OpenTES3` (`9b101358a`), the retail ESMs and BSAs read with scratch readers (`gfxaf/` in the scratchpad: a copy of
the `mesh-cost.mjs` NIF parser that keeps `NiUVData` keys, a DXT decoder, a placement and water-level reader; nothing
in the repo), and the release 2c draw-up frames that happen to show a Vivec canal fall
(`.claude/worktrees/sweep-d302fd67/wasm-build/harness-out/drawup/webgl2-vivec-canton-{noon,dusk,night}.png`,
s1280's `vivec-canton` pose, the fall near (265, 330)). No timing of the mist exists: the CPU figures below are
estimates to be measured. Related: `water-ripples-wakes-splashes.md` (WR1-WR6, the ripple map WF2 and WF3 reuse),
`particles-soft-fade-size-eye.md` (SP3: the mist at 84.5% alpha), `materials-glass-metal-classes.md` and
`materials-pbr-lite.md` (the class file WF4 adds to), `effects-spells-in-depth.md` (S7, the distortion bin WF7 reuses),
`lava-molten-glow-heat.md` (lava is the other big UV-scrolled family WF0 protects), OT3-1157 (R5), OT3-1149 (step 3:
freeze culled particle systems), OT3-1147 (foam), OT3-1070 (the waterfall textures' missing mips, already built in
the browser by `ddefbcb03`).

## Today

### What the game places

Every flowing-water model in the three ESMs (all with a model record; counts are placements):

| model | placements | where | what it is |
|---|---|---|---|
| `ex_vivec_waterfall_01` | 305 (70 outside) | the Vivec canton outfalls and canals, Molag Mar; inside: all 8 canalworks (16-36 each) | two sheets, 226 units (3.2 m) high at scale 1, placed at 0.67-1.12 |
| `ex_vivec_waterfall_05` | 62 (9 outside) | tombs, Urshilaku burials, Norenen-dur, Old Mournhold, Bamz-Amschend; Vivec cantons | two sheets, 458 units (6.5 m), placed at 0.5-2.0 |
| `ex_vivec_waterfall_03` | 17 (6 outside, Vivec Temple) | a chute: 647 units of slope, then a 325-unit drop | two sheets |
| `in_om_waterfall`, `_small` | 6 + 10 | Old Mournhold | Tribunal's copies: same textures, specular 1 / glossiness 0.25 authored (ignored: Morrowind NIFs get no specular, `nifloader.cpp:2855`) |
| `ex_waterfall_mist_01`, `_s_01` | 176 + 247 | at the foot of nearly every fall | one particle system each (below) |
| `ex_mh_pav_water_spray` + `ex_mh_pav_fountain` | 6 + 1 | Mournhold, Plaza Brindisi Dorom | the game's only real fountain: a 4.6 m jet (75 drops/s, 1.33 s, size 112) and a mist (120/s, 0.83 s, size 87) per spray |
| `ex_vivec_p_water_01` | 1 | Vivec, Temple (the palace pools) | two 5,300 x 5,500-unit sheets, alpha 0.5, U scrolled at 1/20 a second |
| `in_m_sewer_fountain_01` | 16 | Old Mournhold sewers | a drain mouth in stone: no water geometry |

Outside, all 85 fall placements and 95 of the mist emitters are in Vivec (cells 2..5, -13..-10) and Molag Mar (13, -8);
one stands at (-10, 17). **The 3x3 active grid around the Foreign Quarter (3, -11) holds 122 of the 180 fall and mist
objects.**

Where the water goes: the foot of each fall against its cell's water level (exteriors at 0; interiors by `WHGT`). All
70 outside `_01` falls end within 40 units of the water (p50 3 units under it): the Vivec canal outfalls. Inside, 35
more do (11 `_01`, 15 `_05`, 3 `_03`, 6 `in_om_waterfall_small`). **The 8 Vivec and Molag Mar canalworks have no water
at all** (cell flags `0x5`: interior, no water): their 160 falls pour into floor drains, so only light and mist matter
there.

### How a fall is built (`ex_vivec_waterfall_01.nif`; `_03`, `_05` and Old Mournhold's are the same recipe)

- Two `NiTriShape` sheets, 64-80 vertices and 84-108 triangles each, about 7 units apart: a lip that curls over the
  spout (normal up, vertex colour 0 at the back edge so the water comes out of darkness) and a near-vertical curtain
  (normals out, about (0, -0.95, 0.1)). The faces are duplicated with flipped normals (two-sided by geometry).
- **Alpha blended** (`NiAlphaProperty` 0x00ED: `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`, no alpha test), **depth write off**
  (`NiZBufferProperty` 1), material ambient and diffuse 1, specular and emissive 0: lit by the sun, the ambient and
  the lamps exactly like the stone around it, with the vertex colours as ambient and diffuse.
- Textures: the back sheet `tx_waterfall_01` (256x256 DXT3, mean alpha 0.58, alpha-weighted luma 145, teal-grey), the
  front `tx_waterfall_02` (mean alpha 0.32, luma 175: the white foam streaks). Together they cover about 71%.
  **Tribunal.bsa overrides both with single-level copies** (65,664 bytes against Morrowind.bsa's 87,488; the top
  level is byte-identical): that is why they were on OT3-1070's list of 31, and `ddefbcb03` already builds their
  chains in the browser.
- Each sheet has an `NiUVController` (loop, frequency 1): V moves by -3 a second on the front sheet and -2 on the
  back, two texture repeats over the 226-unit height, so **the foam falls at 339 units/s (4.8 m/s) and the body at
  224 (3.2 m/s), the same at the lip as at the foot.** `_05`: 527 and 396 units/s. On the web the scroll works since
  OT3-924 (`fa223ea2b`: `UVController::setDefaults` adds `osg_TextureMatrixN`, `objects.vert:128` reads it).

### The mist (`ex_waterfall_mist_01.nif`, `_s_01` is the same)

`NiParticleSystemController`: 150 particles a second, life 0.67 s (so **100 alive at all times**, quota 250), size
60 units, thrown up at 300 +/- 45 units/s over a hemisphere, `NiGravity` 315 down: the spray climbs to about 130
units (1.9 m) before it fades. `NiParticleGrowFade` 0.067 / 0.333 s. Texture `tx_waterfall_mist_01` (32x32, mean
alpha 0.06: 96% of the texels under 0.2), lit (material ambient and diffuse 1, `NiVertexColorProperty` lighting
E_A_D). Through the soft-particle shader (`particles-soft-fade-size-eye.md`) it draws at 84.5% of its alpha (SP3)
and fades over 20 units (0.33 x 60) where it meets the water.

### What the frames show (s1280 `vivec-canton`, release 2c)

Crop of the fall at (255-275, 315-345): luma p50 103 at noon, 51 at dusk, 35 at night, against 11, 7 and 4 for the
canton wall beside it. It reads as water at every hour: the bright texture and the outward normal catch the sun and
the moon (no lamp is within reach: the nearest light to each of the 70 outside falls is a streetlight 223 units off
or more, and no `blue coast ref` reaches one). The mist shows as a white haze at the foot at noon. **The canal under
it is as flat as anywhere else: no rings, no foam, no disturbance where 3 m of water lands.**

## Findings

### 1. A generated normal or specular map does not follow the scroll (affects R5)

`ShaderVisitor::applyStateSet` adds an auto-detected normal map (`shadervisitor.cpp:397-447`, `[Shaders] auto use
object normal maps`) or specular map (`:463-487`) on a new unit, `texAttributes.size()`. The geometry gets UV set 0
copied to that unit (`:906-908`), but **no `osg::TexMat`**: the `NiUVController` was built at load for the units bound
then (`nifloader.cpp:935-944`, "only for textures which use the given UV Set"), so it never animates the new one, and
on the web `textureMatrixUniforms` lists only units that carry a TexMat (`shadervisitor.cpp:827-845`), so the new unit
reads identity. `objects.vert:148` computes `normalMapUV = gl_TextureMatrix[@normalMapUV] * gl_MultiTexCoord@normalMapUV`.

Result: once R5 (OT3-1157) generates `tx_waterfall_01_n` in the browser, the colour flows and the relief under it
stands still. **50 retail NIFs carry an `NiUVController`**: the 5 waterfalls, 6 lava pools (`in_lava_*`: molten and
crust both scroll), `act_hot_oil_512`, the Ghostfence and Bloodmoon force fields (8), `terrain_ashmire_01` (78
placements), `ex_vivec_p_water_01`, `contain_egg_kwama00`, Akulakhan's heart, the ice wall, and 13 spell effects.
It is the same for a hand-made `_n` or `_spec` file dropped in by a modder today (upstream has the same code).

### 2. The mist is stepped every frame, visible or not

`nifloader.cpp:1280` makes each NIF particle system an `osgParticle::ParticleSystem` whose `_freeze_on_cull` stays
false (osgParticle's default; nothing in `components/` or `apps/` sets it: OT3-1149's step 3 is still open). The
updater and the emitter then step it on every update traversal (`ParticleSystemUpdater.cpp:46`,
`ParticleProcessor.cpp:108`), culled or not. Activators with particles are never paged in the active grid
(`objectpaging.cpp:784-790`: `getNumChildrenRequiringUpdateTraversal() > 0` keeps them as live objects), so every
loaded mist is a live system.

- Vivec, 3x3 grid round the Foreign Quarter: about 60 mist emitters, so **about 6,000 live particles**, each moved,
  aged, gravity- and fade-processed every frame, with the player looking out to sea or not. Molag Mar Canalworks: 35
  emitters, 3,500.
- At an estimated 50-150 ns a particle on the wasm main thread (to be measured), that is **0.3-0.9 ms a frame in
  Vivec**, 0.2-0.5 ms in Molag Mar Canalworks: 1-3% of the live 29-37 fps exterior frame, which is CPU-bound
  (`renderer-parity-measured-overhaul.md`). Drawing costs only the visible ones (one sorted blended draw each).

### 3. The plunge leaves the water flat

The ripple map (`water-ripples-wakes-splashes.md`) is stamped only by actors and bow projectiles
(`RippleSimulation::update`, `projectilemanager.cpp:740/765`). The 105 falls that end in water (70 of them on the Vivec
canals you walk beside) never stamp it, and the water shader has no foam term (`water.frag`: only the wobbly-shore
fade). A real plunge pool is the busiest water in a scene: rings and chop spreading out, and a white patch where the
air comes up.

### 4. Lit like stone, no sheen

The sheets are diffuse-only with outward normals. On a sunny day a fall facing away from the sun drops to the
ambient like the wall beside it, while falling water, which scatters light inside it, stays bright on its shaded side
and shows small moving glints on its lit side. The authored specular of Tribunal's falls (1, glossiness 0.25) is
dropped by the Morrowind rule (`nifloader.cpp:2855`), which is right for vanilla and leaves the water matte.

### 5. Constant speed down the drop

The scroll is one V rate for the whole sheet: the foam moves as fast at the lip as at the foot, which reads as a
conveyor belt. Falling water leaves a lip at about 1 m/s and reaches `sqrt(v0^2 + 2 g h)`: 7.9 m/s at the foot of a
3.2 m `_01`, 11.3 m/s at the foot of a 6.5 m `_05`. The authored rate (4.8 m/s on the front sheet) is about right as
an average. Placement scale makes the world speed proportional to the scale (0.5-2.0 on `_05`), where physics says
the square root: a 2.0 fall runs 1.41x too fast, a 0.5 fall 0.71x too slow.

### 6. Paged falls beyond the active grid (a check, not yet seen)

**Corrected 2026-12-24 (OT3-1402): they should move.** The Vivec falls are auto-play (`NiBSAnimationNode`, flags 0x2a), so
their scroll is a cull callback, which the far copy keeps; see `effects-forcefields-ghostfence-akulakhan-crater.md`. Not
seen in a picture. The text below is as first written.

Outside the active grid the falls are paged (`typeFilter` takes `REC_ACTI` far too, `objectpaging.cpp:60-80`): the
copy drops particle systems (`:208-211`, so no mist far off, which is fine) and is merged as static geometry, so the
`NiUVController`'s update callback and the web's per-frame `osg_TextureMatrix0` do not come with it. **The far falls
are probably frozen** (still streaks). Vivec spans 4x4 cells and the page's view distance is 2 cells, so from the
Foreign Quarter plaza the Arena and Temple cantons' falls may stand still. Not seen in a frame yet (a still cannot
tell).

### 7. The two sheets can swap order

Both sheets sit in the transparent bin with depth write off; OSG sorts them by bound centre, and their centres are
about 6 units apart. Seen side-on the order flips. With the measured means (back 145 at 0.58, front 175 at 0.32, on a
50-luma canal) the composite moves between 122 and 128 (4%). Small, and only where the camera crosses the plane
between the centres. Not proposed unless a frame shows it.

## Proposal

### WF0 (P1 with R5, free, every tier): added maps follow the diffuse's texture matrix

When `ShaderVisitor` adds a normal, normal-height or specular map, and the diffuse unit carries a `TexMat`, give the new
unit the same treatment: on desktop, set the diffuse's `TexMat` object (shared, so the controller's `apply` moves both)
on the new unit; on the web, list the new unit in `textureMatrixUniforms` and let the shader read the diffuse's
uniform for it (`@normalMapUV`'s matrix = the diffuse's). Simplest and renderer-neutral: a define
`normalMapFollowsDiffuse` (and `specularMapFollowsDiffuse`) that makes `objects.vert` write
`normalMapUV = diffuseMapUV` when the added unit copied UV set 0 from the diffuse (always the case for an auto map).
Then every UV-scrolled family (waterfalls, lava, force fields, the ashmire, spell effects) keeps its relief locked to
its colour.

### WF1 (P2, CPU, every tier): freeze what you cannot see

OT3-1149 step 3 (`partsys->setFreezeOnCull(true)` in `handleParticleSystem`), with the waterfall numbers as its
acceptance case. osgParticle then steps a system only if it was culled in within the last 2 frames. A mist that comes
back into view resumes from the particles it had (at most 0.67 s old, gone within a second): no burst, since the
updater's and the emitter's own times advance every frame. Keep weather (`sky.cpp:456`, its own updater) and the
local player's effects unfrozen. Reflection and shadow cameras are cull traversals too, so a mist drawn only in a
reflection still counts as seen and keeps stepping: correct.

### WF2 (P2, after WR1-WR3, every tier with a cap): the plunge stamps the ripple map

A static ripple emitter at the foot of each fall that ends within 40 units of its cell's water (105 placements):

- **Where:** at cell load, for an `ACTI` whose model is one of the five fall NIFs (a short list in the class file,
  WF4), the plunge point is the ref's transform applied to the mesh's foot centre (`_01`: (0, -70, -112); `_05`: (0,
  -238, -239); `_03`: (0, -142, -219); `in_om_waterfall_small`: (0, -150, -219)), and kept only if it is within 40
  units of the water height.
- **What:** one stamp a ripple step with WR3's `vec4` (radius = 0.6 x the sheet's half-width x scale, 40-60 units;
  strength 0.6 breathing +/- 30% at 2-3 Hz from a hash of the position, so neighbours do not pulse in step). The rings
  then spread down the canal at the wave speed and die by WR2's half-life.
- **WR1 must count them:** a static emitter in range keeps the map awake (the Vivec canals then pay the ripple passes
  as they would with a swimmer; Ald'ruhn still sleeps).
- **Cap:** the nearest 4 in the map's 2,560-unit square (low: 2), because the blobber loops over every emitter for
  every texel (`ripples_blobber.frag:20`).

**January, off, `?fallripple=1` (OT3-1248, branch `ot3-jan-falls`, not run, not seen).** What differs from the text above:
- The list of the falls is the water's own, shared with WF3 (`mwrender/fallfoot.hpp`), not in `RipplesSurface` and not in the class
  file. The stamps go in with the swimmers', so WebGPU's compute pass has them without a change, and no shader changed.
- **Within 1,100 units of the player, not in the whole square:** the water fades the map out at 1,024 units, so a fall farther off
  would keep it awake for rings nobody sees. A fall fades in between 1,100 and 850.
- The radius is 0.6 of half the width, 43 units for a fall of the usual size, 29 for the small ones inside (not raised to 40).
- **Cost.** Four stamps are little; the map that stays awake is not. By WR1's estimate its two passes take 0.05 to 0.1 ms on a
  graphics card of its own and 0.3 to 0.8 ms on an integrated one at 1024 texels (mid), an eighth of that on low: as beside a
  swimmer, and only within 1,100 units of a fall. On mid with an integrated GPU that is over the 0.1 ms wished for: measure
  Vivec's canals before it goes on there.
- Pictures: s2009, look `fallripple`. The ticket's `canal` view for s1001 is not written: s2009 compares off and on already.

### WF3 (P2, mid and high): foam where it lands

WR6's foam channel, fed also by the static emitters (a foam source of radius 1.5x the ring), and drawn by OT3-1147's
shore-foam colour in `water.frag`. Mid: a cheaper stand-in with no new target: whiten the water by
`smoothstep(0.15, 0.6, |ripple height|)` within the plunge radius (the height is already fetched for the normal),
times 0.5. A white churn 1-2 m across at the foot of every canal outfall, moving with the rings.

**January, off, `?fallfoam=1` (OT3-1257, branch `ot3-jan-falls`, not run, not seen).** What differs from the text above:
- **It does not hang on the rings.** Those come only with WF2 and swimmers; the foam has a place of its own, and a ring that
  stands high (`rippleMap.r`, still one read) thickens it. So the two looks can be judged apart.
- **WR6's foam target does not exist**, so high gets what mid gets. The froth is two reads of the water's normal map that grow
  outward from the foot and take turns, whole in the middle, flecks at the rim, 180 units across.
- **Where:** `mwrender/fallfoot.hpp`. In the game's files 70 outdoor falls (Vivec, Molag Mar) reach the sea, 34 more a cell's water
  inside (Laterus and Kakuna Burial, Bamz-Amschend, the Temple Gardens under Mournhold ...). The canals of the Canalworks are a mesh
  and not water, so nothing there. `in_om_waterfall` never reaches water. The six nearest within 3,500 units, faded in and out.
- Low has no realistic water and gets nothing. Cost on mid and high: six distance tests a water pixel while a fall is near, two
  reads inside the foam: 0.01 to 0.03 ms by estimate, not measured.
- Pictures: s2009, look `fallfoam`. Inside, by hand: Urshilaku, Laterus Burial, before (5308, 7612, -4).

### WF4 (P2, mid and high): a white-water class

In the class file (`materials.yaml`, `materials-pbr-lite.md` steps 1-2), a `whitewater` class matched on
`tx_waterfall_01`, `tx_waterfall_02`, `tx_mh_water_spray*` (the fountain), `tx_v_water_01` (the palace pools, with
the scatter at half):

- **Scattering:** wrap the diffuse, `max((N.L + w) / (1 + w), 0)` with `w = 0.6`, and add a back term
  `0.35 x max(-N.L, 0)` (light through the sheet). A fall on the shaded side of a canton then sits at about
  0.4 of its lit side instead of the ambient alone; at night nothing changes much (the moon and the ambient already
  light it: see "What the frames show").
- **Sheen:** the PBR-lite specular with `f0 0.02`, roughness 0.35, the normal from R5's generated map of the
  scrolling texture (needs WF0), strength scaled by the texel's alpha so glints sit on the water, not on the gaps.
  Small moving glints on the sunlit side; the lamps of the canalworks (`light_torch_01_128`, 18 in Arena Canalworks)
  glint on the curtains beside them.
- Morrowind stays: no colour change, the same texture and the same coverage; the class only shapes the light.

**January, off, `?whitewater=1` (OT3-1264, branch `ot3-jan-falls`, not run, not seen).** What differs from the text above:
- The names stand in `components/sceneutil/whitewater.hpp`, not in `materials.yaml`: a change there makes every browser
  paint its generated normal maps again. `whiteWater` is a uniform with a root value of 0, so there is no define and no new
  shader key; with the look off, one false branch a pixel of objects and ground.
- **The falls have no generated normal map** (their class is `none`, and a map would be one more texture for 2 names). The
  streaks' slope is worked out in the shader from three reads of the diffuse texture, along the sheet's own two directions
  (`lib/material/whitewater.glsl`), so it runs down with the scroll. Where the water lies flat it has no slope.
- **The shadow.** The dark side of a fall mostly lies in the shadow of the canton it falls from, where the plain wrap would be
  multiplied by nothing. 0.6 of the scattered light stays in a shadow; that number is a guess for the pictures.
- The spray and the Mournhold fountain are particles, lit per vertex: not in it. The palace pools are, at a half: scatter and
  highlight, no streaks.
- Mid and high only (it lives in the PBR branch; `?pbr=0` turns it off with the rest). Low: nothing. Cost: three reads and
  about 60 instructions on the pixels of a fall in the picture, 0.02 to 0.05 ms by estimate, not measured.
- Pictures: s2009, look `whitewater` (`white-sun`, `white-shade`, `white-north`, `white-night`, `white-rain`), new places from
  the game files. In a room with lamps (Vivec, Arena Canalworks) it is to be looked at by hand.

### WF5 (P3, free): faster at the foot

In `objects.vert`, under a `@flowSheet` define (set for the `whitewater` class only), replace the scrolled V by a
flow-time mapping: with `s` the distance below the lip in world units (object-space `zTop - z`, times the placement
scale `length(gl_ModelViewMatrix[0].xyz)`; `zTop` per drawable as a uniform set at load from its bound), the texture
coordinate becomes `vTop - K * tau(s) - rate * t`, `tau(s) = (sqrt(v0^2 + 2 g s) - v0) / g` with `v0 = 70` units/s
(1 m/s) and `g = 686` units/s^2 (9.8 m/s^2), `K` chosen so the mean speed over the authored height equals today's
rate. The streaks stretch as they fall and the lip turns over slowly; the average speed stays Bethesda's. The scale
correction (`/ sqrt(scale)`) falls out of the same mapping.

**January, off, `?fallspeed=1` (OT3-1274, branch `ot3-jan-falls`, not run, not seen).** What differs from the text above:
- **No shader and no define.** How fast a scrolled texture runs over a stretch of the sheet follows from how much of the texture lies
  on it, so the same law is written once into V when the mesh loads (`components/nif/fallflow.hpp`). It costs nothing in a frame, and
  the paged copies in the distance have it by themselves.
- **"The same at the lip as at the foot" is not right.** Counted on the meshes, the foam of `_01` runs at about 570 units a second over
  the lip, 330 below it and 540 at the foot. Laid out anew: 170, 280, 430, 580, 770. The time from lip to foot stays Bethesda's.
- The lip is the row before the sheet goes down by more than two parts in five of its way; what flows toward it keeps its pace.
- Five files by their hash; a mod's own waterfall stays as it is. **The placement scale is not corrected** (a fall drawn at twice the
  size runs 1.4 times too fast): one mesh serves all sizes.
- Only a film shows it: s2009, look `fallspeed`, scenes `speed-tall` and `speed-east`, both clips of each.

### WF6 (P3, check first): paged falls

**Answered by reading (OT3-1402, commit 982825973):** the paged copy keeps the callbacks that move a texture, so the far falls run.
No film of it yet.


Take one frame pair (below). If the far falls are frozen: animate them without the controller. The scroll is linear
in time (V = -rate x t, loop), so a `@flowSheet` drawable can read `osg_SimulationTime` and a per-drawable `rate`
uniform (from the `NiUVData` keys at load) in the vertex shader; the paged copy keeps the uniform (stateset copied)
and needs no update callback. Same code as WF5.

### WF7 (P3, high only): the air behind the fall shimmers

A distortion copy of each fall's front sheet through the bin S7 proved (`effects-spells-in-depth.md`, s1020 passed on
release 2): offset from `tx_waterfall_02`'s own luma, scrolled with it, strength 0.02-0.04, faded to 0 beyond 1,500
units. The spout and the wall behind the curtain wobble as through real falling water. A mesh-fix-list entry for the
five NIFs (`shader: distortion`), so no NIF is edited.

**Not proposed:** simulated or particle-built falls, new meshes, volumetric spray (none fits the browser budget, and
the sheets are Morrowind's look); reflecting the falls in interior water (the clamp at reflection detail 2,
`water.cpp:466`, leaves out `Mask_Object` for every interior object; a waterfall-only mask is possible but buys
little where 160 of the inside falls have no water under them); sorting the two sheets (Finding 7).

## How-to

Files: `openmw/components/shader/shadervisitor.cpp` (WF0), `openmw/files/shaders/compatibility/objects.vert` (WF0,
WF5, WF6), `openmw/components/nifosg/nifloader.cpp` `handleParticleSystem` (:1280, WF1),
`openmw/apps/openmw/mwrender/ripplesimulation.{hpp,cpp}` and `ripples.{hpp,cpp}` (WF2), `openmw/apps/openmw/mwworld/
scene.cpp` (WF2: register at cell load beside `addObjectToScene`), `openmw/files/shaders/compatibility/water.frag`
and `ripples_simulate.frag` (WF3), `files/data/materials/materials.yaml`, `files/shaders/lib/light/util.glsl`,
`lighting_fragment_impl.glsl` (WF4), the mesh-fix list (`components/nif/meshfixes.cpp`, WF7), the WebGPU translation
(`wasm-build/webgpu/`, `permutations.mjs` for `normalMapFollowsDiffuse`, `flowSheet`; the ripple compute shaders
`ripples_*.comp.wgsl` for WF2/WF3), `play/index.html` (the per-tier switches).

1. **WF0.** In `applyStateSet`, after adding the auto normal or specular map at `unit`: if the diffuse unit has a
   `TexMat` (the `mTexMatUnits` bit, `:315-322`), set `mRequirements.back().mNormalFollowsDiffuse = true` (and the
   specular twin). In `createProgram`, map it to the define `normalMapFollowsDiffuse` = 1. In `objects.vert` (and
   `groundcover.vert`, `bs/*.vert` where they read `normalMapUV`): `#if @normalMapFollowsDiffuse normalMapUV =
   diffuseMapUV; #else ... #endif`; same for `specularMapUV`. Test: a host gtest in the style of
   `webgpu-wgsl.test.ts` (the visitor sets the flag only when the diffuse has a TexMat) and the permutations corpus
   with the define on and off; a frame with `?automaps=1` and a hand-made `tx_lava_crust_n.dds` (a flat-blue normal
   with one stripe) in `in_lava_256`: the stripe moves with the crust.
2. **WF1.** `partsys->setFreezeOnCull(true)` in `handleParticleSystem`, except when the NIF is the player's own effect
   (pass a flag from `Animation::addEffect` for the local player) and never for `sky.cpp`'s systems. Count it: add
   `liveParticles` and `steppedParticles` (sum of `numAliveParticles()` over systems stepped this frame, from a visitor
   run once a second) to the existing `__omwNifStats` hook. Test: a scenario pose in Vivec at the Foreign Quarter
   plaza facing the canal, then turned 180 degrees out to sea: `steppedParticles` falls from about 6,000 to the few
   in view; frame time from `__glPerFrame` (median of 12) before and after with `?freezecull=0|1`.
3. **WF2.** `RipplesSurface`: a second list `mStaticEmitters` (`vec4` xy, radius, strength) filled once per cell
   change from `Scene` (an `addStaticRipple(pos, radius)` on `RippleSimulation` called when a fall ACTI is added; the
   foot table above in the class file as `ripple: {foot: [x, y, z], halfWidth: w}` per model); every step pick the
   nearest 4 (low: 2) inside the map's square and append them to `positions`. Depends on WR2's fixed step and WR3's
   `vec4` stamp (so the strength exists) and must wake WR1's sleep. WebGPU: the same list into the compute blobber's
   uniform. Test: s1001 gains a `canal` view: the Foreign Quarter outfall at (cell 3, -11) from 600 units, the water
   in the lower third; frame difference between two shots 200 ms apart in a 300-unit circle round the plunge point
   must exceed the open water's by 3x; a `?fallripple=0` boot shows none.
4. **WF3.** High: WR6's foam target fed by the static emitters too. Mid: in `water.frag`, `foam = 0.5 * smoothstep(0.15,
   0.6, abs(rippleHeight))` limited to the plunge discs (pass the up-to-4 plunge points as a `vec4` uniform array;
   distance test per pixel), mixed toward the shore-foam colour (OT3-1147's constant, or `vec3(0.85)` until then).
   Test: the same `canal` view; the plunge disc's luma rises 15-30 over the open water's, nothing changes elsewhere.
5. **WF4.** The `whitewater` class in `materials.yaml` (`wrap: 0.6`, `back: 0.35`, `f0: 0.02`, `roughness: 0.35`,
   `alphaSpec: true`; the palace water `scatter: 0.5`); the wrap and back terms in `lighting_fragment_impl.glsl` under
   `#if @wrapDiffuse` (a define so other objects pay nothing); the specular through PBR-lite. Test: s1280
   `vivec-canton` at noon, dusk and night with `?pbrlite=0` against the default: the fall crop's luma at noon within
   +/- 10% of today on its lit face, its shaded face (a second pose from the other side of the canal) at 1.5-2.5x
   today; a turn sequence shows glints that move with the streaks, not blinking between consecutive frames (the
   specular AA line of the glass note).
6. **WF5 + WF6.** The `@flowSheet` path in `objects.vert` (uniforms `flowTop`, `flowRate`, `flowK` per drawable, set at
   load by the class loader from the bound and the `NiUVData` keys; the `NiUVController` is then removed from those
   drawables so the two do not add up). Test: a 12-frame burst (s1001 style, unsettled) of a `_05` fall in Urshilaku,
   Laterus Burial: the foam streaks' displacement between frames is 1.5-2.5x larger at the foot than at the lip; the
   far-fall pair for WF6: the Arena canton seen from the Foreign Quarter plaza (outside the active grid), two shots
   1 s apart, the fall's box differs (it moves) with the fix and is identical without it.
7. **WF7.** A mesh-fix entry per fall NIF adding a third, distortion-only copy of the front sheet; `strength` 0.03,
   `fadeEnd` 1500. High tier only (`[Shaders] web fall haze`). Test: s1020's method with the fall as the source: the
   spout's edge behind the curtain shifts by 1-4 px between frames, nothing beside the fall moves.

Order: WF0 before or with R5's first normal maps; WF1 now (it is OT3-1149's step 3 and costs nothing); WF2 and WF3
after WR1-WR3; WF4 with PBR-lite; WF5/WF6 together; WF7 last.

**Cost per tier.**

| | low | mid | high |
|---|---|---|---|
| WF0 | free (a varying copy) | free | free |
| WF1 | **saves** ~0.3-0.9 ms CPU a frame in Vivec, 0.2-0.5 ms in Molag Mar Canalworks (estimate) | same | same |
| WF2 | 2 stamps: one blobber loop each over the map (512x512 with WR1: ~0.01 ms each on an iGPU); keeps the map awake beside the canals | 4 stamps at 1024: ~0.03-0.06 ms each (estimate) | same |
| WF3 | off | one `smoothstep` and up to 4 distance tests per water pixel: under 0.05 ms at 1080p | WR6's foam target (+1 MB) |
| WF4 | off (PBR-lite off) | ~20 ALU on fall pixels only (a few % of the screen at most): under 0.02 ms; R5's generated normals for 2 textures (~0.7 MB RGBA8 with chains) | same |
| WF5/WF6 | ~10 ALU a vertex on fall sheets (80 vertices each): nothing measurable | same | same |
| WF7 | off | off | one distortion draw per fall in view (Vivec: 10-30) and the distortion pass on those frames |

Memory: WF2's static list is a few hundred bytes; WF3 high +1 MB. Download: none (all derived from the player's own
files; the class file grows by a few lines). **Needs:** an engine rebake (C++, shaders, the class file, WebGPU
permutations and the ripple compute shaders); no peer rebuild (the peer renders nothing). Licences: the numbers are
measurements of the player's own retail files; no content is shipped. Wrap lighting and transmission are textbook
(Green 2004, GPU Gems 1 ch. 16); the flow mapping is free-fall kinematics.
