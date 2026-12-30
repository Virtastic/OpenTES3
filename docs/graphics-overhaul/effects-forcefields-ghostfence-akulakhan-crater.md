# Force fields, Akulakhan's smoke and the crater cloud (OT3-1065, pass 39)

**Priority: P2** (FF1, FF2, AK1), P3 (AK2, RC1). Effects and realism track, next to
`particles-lighting-classes-glow-census.md` (GL1-GL3: its GL3 covers the Ghostfence *sparkle* past the grid; this note
covers the fence's *sheets*), `lights-mood-negative-darkness-daylight.md` (the Ghostfence's blue light wash),
`particles-soft-fade-size-eye.md` (soft fade) and `water-falls-fountains-mist.md` (UV-scrolled families). Notes only.
Measured on the retail masters and BSAs (read-only) with scratch readers that are not in the repo. No run.

Answers three items from the queue: the Ghostfence pylons' own look, `in_akulakhan00`'s 18 `Tx_Dagoth_Cloud` systems
(glow or steam, and their live count), and the related "blight cloud" over the crater.

## What the files hold

### The Ghostfence force field (and its four relatives)

| record | mesh | placements |
|---|---|---|
| `ex_gg_fence_s_01` to `_04`, `ex_gg_fence_s_h_01` (ACTI, script `GhostfenceScript`) | `x\ex_gg_fence_s_*.nif` | **66** (10 + 16 + 26 + 13 + 1), outside from (-3, 9) to (5, 12), plus 2 in Ghostgate |
| `puzzle canal force field` (ACTI) | `x\ex_gg_fence_s_01.nif` | 1, Vivec, Puzzle Canal, Center |
| `active_mh_forcefield_01`-`_04` (STAT, Tribunal) | `f\active_mh_forcefield.nif` | 4, Mournhold, Ignatius Flaccus' House |
| `bm_mazegate_01`-`_03` (DOOR), `bm_aesliipforcefield` (ACTI, Bloodmoon) | `f\active_bm_forcefield.nif`, `f\bm_forcefield.nif` | 4, Mortrag Glacier and Aesliip's Lair |

The pylons and walls between the sheets are separate statics (`ex_gg_fence_01`-`_04`, `ex_gg_pylon_01/02`: 61 + 5 +
66, plain opaque `tx_v_*` stone).

Each sheet mesh is **three parallel planes 2 units apart**, each one both sides in geometry (normals +Y and -Y, so
nothing depends on back-face culling). `ex_gg_fence_s_01` is 4,086 x 4,071 units (58 m wide and tall), 48 triangles a
plane. Texture `tx_gg_fence_01`/`_02`: 256 x 256 DXT3, pale blue (mean RGB 139, 165, 204), mean alpha 0.65, tiled 4
times across, so about 4 units (6 cm) a texel. Material, Morrowind version: **alpha 0.5, emissive 0.3**, ambient and
diffuse 1, blending `SRC_ALPHA, ONE_MINUS_SRC_ALPHA` (flags 0xED), lit. Two planes scroll `v` by 2 per 8 s, the third by
1 per 8 s, and `u` wobbles by +-0.05 over 8 s (`NiUVController`).

- **Opacity:** each plane covers 0.5 x 0.65 = 0.33, three planes 1 - 0.67^3 = **70%**. The fence is close to a wall.
- **Tribunal and Bloodmoon redid the material:** the same three planes and the same scroll, but **alpha 0.2 and emissive
  0.5**, so 1 - 0.87^3 = 34% coverage and brighter for its coverage. Bethesda's own later look is the thinner, more
  self-lit one.
- **Lit like a wall.** With emissive 0.3 and diffuse 1, the side facing the sun is the bright one. At noon the two sides
  of the same sheet differ by the sun term (`N.L`), and at night the sheet is emissive 0.3 x texture plus the night
  ambient: a dim grey-blue, with the blue look coming from the placed lights.
- **Corrected 2026-12-24 (OT3-1402, read, no picture yet): the sheets do move past the active grid.** The next point is
  wrong about the scroll. Their meshes start by themselves (`NiBSAnimationNode`, flags 0x2a, auto-play), so
  `nifloader.cpp` hangs the `NiUVController` on the node as a **cull** callback with the frame's own time, and
  `CopyOp::handleCallbacks` puts cull callbacks back on every copy, near or far; only update callbacks are lost. The same
  holds for the Tribunal and Bloodmoon `active_*_forcefield` and the Vivec falls. The sparkle (particles) is still lost.
- **(Superseded for the scroll, see above.) Past the active grid it freezes.** `ObjectPaging` pages `REC_ACTI` into the distant chunks (`typeFilter`, far = true,
  `apps/openmw/mwrender/objectpaging.cpp:60-80`), and its `CopyOp` returns `nullptr` for every callback
  (`objectpaging.cpp:359`) and for every particle system (`:208-211`, `:338`). So beyond the active grid (mid and high
  tiers, out to 12,288 and 16,384 units) the sheets stand still: no scroll, no wobble, no sparkle. Seen from Ghostgate,
  the fence's nearest cells move and the rest of the line is a still blue wall.
- `GhostfenceScript` disables every sheet and the sparkle once `C3_DestroyDagoth` reaches 20. In OpenTES3 that journal
  is per character, so friends who are further on see no fence. The paged copy honours `Disable` through the ref
  tracker; nothing graphics-specific is needed.

### Akulakhan's 18 smoke systems

`i\in_akulakhan00.nif` (one placement, Akulakhan's Chamber). Every system uses `Tx_Dagoth_Cloud` (128 x 128 DXT3, a
**dark red-brown smoke**, mean RGB 103, 66, 58, mean alpha 0.13), additive (`SRC_ALPHA, ONE`) and lit (emissive 0,
ambient and diffuse 1).

| systems | when | numbers | live |
|---|---|---|---|
| `blight`, `blight01`-`03` | always (auto-play) | size 50, 22.5/s, 2 s, at the chest (local z 5,163-5,523) | 45 each |
| `mainblight` | always (auto-play) | size 350, 15/s, 4.67 s, over the head (z 7,882) | 70 |
| `SuperSpray01`-`13` | **only while `Death1` plays** (no auto-play flag, so `nifloader.cpp:1451` freezes them) | size 200-500, 1,500/s for 0.13-0.2 s, life 1-1.67 s, capped at 199-300 each | 0, then bursts |

- **The live count.** The queue's "~19,750" is rate x life. The real numbers are about **250 particles at idle**. During
  the 26.67 s collapse (`EndGame` runs `"in_akulakhan00"->PlayGroup, Death1` after the Heart is destroyed), the 13 bursts fire
  at 0.07, 0.33, 3.2, 3.8, 9.6, 10.0, 11.53, 12.0 (two) and **15.8 s (four at once)**: 3,800 particles in all, at most
  about **1,200 alive together** (15.8-17.5 s).
- **Fill.** The burst nodes sit 300-3,000 units from the Heart's platform. At 2,000 units a 375-unit particle is about
  175 px wide at 1080p (60 degree FOV), so the 15.8 s peak is about 37 Mpx of additive blending, roughly **18 full
  screens of overdraw** for 1.5 s (an estimate; the soft fade and the texture's 62% fully transparent texels do not save
  the fill). On a low-tier iGPU that is an estimated 9-18 ms a frame at the peak, and less at the smaller bursts, in the game's last scene.
- **Glow or steam: smoke.** The same texture is alpha-blended smoke in `active_blight_large` and `active_akhul_steam`.
  Drawn additive and lit, it can only add a faint red haze. The chamber has ambient luminance 0.11 (RGB 20, 30, 30), a red
  directional light (255, 140, 140), deep red fog, `lava_light_4096`, two pure-red `akul_glow_1024` and four 6th House
  braziers. So the smoke reads as red-lit haze, which is right. **Keep it lit; it does not belong in GL1's self-lit
  list.**

### The crater cloud

`blight cloud` (ACTI, `f\active_blight_large.nif`), one placement in cell (2, 8) at (20,864, 68,960, **10,816**): 576 units
above the crater floor (10,240) and **7,000-8,000 units below the rim** (17,600-19,000). So it is the swirl inside the
crater, seen only from the rim or within it, and `EndGame` disables it. It is 10 animated cylinders (`Tx_Dagoth_cloud02`,
`NiAlphaController` fades, keyframed growth, up to 3,300 units wide) plus one particle system (size 750, alpha-blended,
**emissive 1**, 96 live).

In the paged copy (1-2 cells away on mid and high: the rim) the particles are dropped and the cylinders keep the alpha
written in the file: 0.40, 0.40, 0.26 and 0.04 for four of them, 0.00 for six, in their file pose. The result is a
still, lit cluster of translucent cylinders that the live object never shows in that state.

## Improvements

- **FF1 (P2): a force-field material for the 11 sheet meshes.** Unlit emissive (the same brightness from both sides and
  at any hour), opacity that grows at grazing angles (a thin glowing membrane is seen through face-on and dense
  edge-on), a soft fade where the sheet meets the ground (the soft-particle depth fade, which already runs in the
  transparent pass), and a small additive term so it glows over what is behind it. Start from Bethesda's own Tribunal
  values (alpha 0.2, emissive 0.5): face-on coverage drops from 70% to about 35%, so the land behind the fence reads, and
  the fence still glows at night. Morrowind stays recognisable: the same texture, colour, scroll and placement. With
  OT3-1110 (HDR), the emissive can go above 1 for a real glow and bloom.
- **FF2 (P2): keep the scroll beyond the grid.** For the force-field class, drive the UV scroll in the vertex shader from
  `osg_SimulationTime` and a per-shape rate uniform, instead of the `NiUVController` callback that paging strips. The
  distant fence then moves like the near one, and the paged chunks stay static data. This is the same pattern as the
  shader-time waterfall and lava scroll in `water-falls-fountains-mist.md`. Share the code if that one lands first.
- **AK1 (P2): cap the Death1 bursts per tier.** Scale the quota of non-auto-play systems with a birth rate of 1,000/s or
  more (only Akulakhan's 13 bursts in the retail data; check `heart_akulakhan`'s 375/s too) by 0.35 on low, 0.6 on mid
  and 1.0 on high. Raise their alpha by `1/sqrt(q)` so the cloud keeps most of its weight. The peak fill falls from about
  18 screens to 6 on low.
- **AK2 (P3, maintainer's call): make the chamber smoke occlude.** Premultiplied "over" with a small additive part
  (`ONE, ONE_MINUS_SRC_ALPHA` with the colour scaled by alpha x 0.7 + 0.3) lets the dark smoke darken what is behind it,
  as real smoke does, and keeps the red glow. This changes the look of the final scene, so it is not a default.
- **RC1 (P3): no frozen controller shapes in paged copies.** In `CopyOp`, drop a shape whose material alpha is driven by
  an `NiAlphaController` (its file alpha is an arbitrary key, not a look). This fixes the crater cloud's still cylinders
  and any other such shape (spell-like activators) from the rim. Alternative: page the cloud as one camera-facing card
  (the plumes note's SM5 card path).
- **Not proposed:** a volcanic plume above Red Mountain visible from across the island. It would be realistic, but
  vanilla has none (the cloud is below the rim), and it would change the island's skyline. Only on the maintainer's
  word.

## Risks

- **Look.** FF1 makes the fence thinner and brighter. Ghostgate is iconic, so ship it with `?forcefield=0` for an A/B and
  start from the Tribunal values, which are Bethesda's. AK1 thins the collapse on low; it stays a cloud.
- **Gameplay:** none. The sheets' collision is separate (the pylons' `RootCollisionNode`); the field has no collision
  in vanilla either. Multiplayer: none. Per-character `Disable` is already respected by paging.
- **Browser:** the depth fade needs the opaque depth texture in the transparent pass. It exists for soft particles on
  WebGL2; on WebGPU check `wasm-build/webgpu/permutations.mjs` gets the new define. FF2's time uniform must not wrap in
  `float` precision over long sessions: use `mod(osg_SimulationTime, 8.0)` (the controllers' period is 8 s).
- **Licence:** none. Our own shader, Bethesda's textures as the player already has them, no new assets.

## HOW-TO

1. **Classify.** In `components/nif/meshfixes.{hpp,cpp}` add a fix kind `material: forcefield` (with optional `emissive`,
   `alpha`), and list the 11 retail meshes in `openmw/files/data/meshfixes/meshfixes.yaml` by hash
   (`x\ex_gg_fence_s_01`-`_04`, `x\ex_gg_fence_s_h_01`, `f\active_mh_forcefield`, `f\active_bm_forcefield`,
   `f\bm_forcefield`, `f\xbm_forcefield`, `r\bm_forcefield`, `r\xbm_forcefield`; the `r\`/`x` ones are the same sheets).
   Keyed by hash, a mod's replacement is left alone. In `components/nifosg/nifloader.cpp` (`applyDrawableProperties`),
   a shape with that fix gets the define `forceField` on its state set, the uniforms `ffEmissive` and `ffAlpha`, and the
   `NiUVController`'s rates as `ffScroll` (`vec4`: `u` amplitude, `u` period, `v` rate, phase). Its `NiUVController` is not
   attached, so the near copy does not scroll twice.
2. **Shader, FF1 and FF2.** In `files/shaders/compatibility/objects.vert`:
   `#if @forceField  uv.x += ffScroll.x * sin(6.2832 * mod(osg_SimulationTime + ffScroll.w, ffScroll.y) / ffScroll.y);
   uv.y += ffScroll.z * mod(osg_SimulationTime + ffScroll.w, 8.0);  #endif`. In `objects.frag`, under `#if @forceField`,
   skip lighting:
   ```glsl
   float facing = abs(dot(normalize(passNormal), normalize(-passViewPos)));
   float a = diffuse.a * ffAlpha * mix(2.2, 1.0, facing);            // denser edge-on
   a *= clamp((sceneDepth - fragDepth) / 64.0, 0.0, 1.0);            // soft.glsl's depth fade, 64 units
   gl_FragData[0] = vec4(diffuse.rgb * ffEmissive, clamp(a, 0.0, 1.0));
   ```
   Blend stays `SRC_ALPHA, ONE_MINUS_SRC_ALPHA`; for the glow term, add `diffuse.rgb * 0.15 * a` to the colour. Mirror
   both files in the twin shader tree. Add `forceField` to `wasm-build/webgpu/permutations.mjs`.
3. **Settings and page.** `[Shaders] web force field = true` in the web block of `files/settings-default.cfg`, and
   `?forcefield=0|1` in `play/index.html`'s settings writer for an A/B.
4. **AK1.** In `nifloader.cpp` `handleParticleSystem`: when the node has no auto-play flag and
   `partctrl->mBirthRate >= 1000`, multiply the particle quota by `[Shaders] web burst particle scale` (0.35 / 0.6 / 1.0 by
   tier, written by `play/index.html`'s tier block), and multiply the system's material alpha by `1/sqrt(scale)`.
5. **RC1.** In `objectpaging.cpp`'s `CopyOp::operator()(const osg::Drawable*)`: return `nullptr` for a drawable whose
   state set carries a material controller from an `NiAlphaController` (tag it with a user value in `nifloader.cpp`
   when the controller is attached, since the copy cannot see the stripped callback).
6. **Tests.** `apps/components_tests/nif/testmeshfixes.cpp`: the `material: forcefield` entry parses, matches by hash and
   is skipped on a wrong hash. A server shader-text test (beside `server/test/terrainpasses.test.ts`) checks that
   `objects.frag`'s force-field path has no lighting call and that the scroll uses `mod`. A unit test of the AK1 quota
   maths: quota 300 x 0.35 = 105, alpha x 1.69.
7. **Prove it** (engine rebake: shaders, C++ and the yaml are baked into `openmw.data`). Add s1280 poses: Ghostgate's
   gate facing the fence and the reverse side, at 12:00 and 23:00, from 600 units (the active copy) and 12,000 units
   (the paged copy, mid and high), each paired with `?forcefield=0`. Read: the two sides' mean luminance within 10% of
   each other (today they differ by the sun term), the terrain behind visible face-on, the far copy's texture moving
   between two frames 1 s apart (a frame difference over the sheet's box), and no hard line where a sheet meets the
   slope. For AK1, a pose in Akulakhan's Chamber that runs `"in_akulakhan00"->PlayGroup, Death1` through the test
   console and records frame times from 15 to 18 s, on low and high, with and without the scale.

**Cost per tier** (1080p; the reference iGPU of `budget-realism-per-tier-combined.md`):

| tier | what | GPU | CPU and memory |
|---|---|---|---|
| low | FF1 + FF2, AK1 at 0.35 | FF1 about 0 (unlit is cheaper than lit; the depth fade is one fetch on pixels already blended); AK1 saves an estimated 6-12 ms a frame at the burst peak | none; FF2 removes 3 controller updates per sheet |
| mid | FF1 + FF2, AK1 at 0.6 | about 0; AK1 saves 3-7 ms during the bursts | none |
| high | FF1 + FF2 (+ RC1), AK1 off | about 0 | RC1: a few fewer blended draws in the crater's paged chunk |

No download and no new textures. Effort: FF1 + FF2 3-4 days with tests, AK1 1 day, RC1 half a day, AK2 half a day after
the maintainer's call. Each needs an engine rebake.
