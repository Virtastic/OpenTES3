# Particle lighting by class: ghosts and atronachs that do not glow in their own tombs, spell colours bleached by the missing clamp, and a census of all 678 retail systems

Area: effects and realism track R1 (light and materials); particles on every tier. Priority: **P1** (GL1: 65
systems that are light sources in the fiction (fire, frost and storm atronachs, ancestor ghosts, bonelords, the
Ascended Sleepers, Dagoth Ur, the Heart of Akulakhan, the Propylon and Dagoth Ur portals, Karstaag's blue fire, the
Ghostfence sparkle) have emission 0 and are lit by the room, so in the tombs where they live they draw at 4-22% of
their texture: free, a load-time material change, every tier), **P2** (GL2: SM2's view-dependent scatter for every
lit alpha-blended particle, not only the plumes, because the fixed normal also mis-lights blood, ash and blight puffs
and cave steam; GL3: the Ghostfence sparkle past the active grid, SM5's cards), and a **measured case for FL1** (the
fire note's particle clamp): 138 spell-effect systems are drawn at 1.5-3x their texture on the web, which bleaches
their colour (summon gold: saturation 0.38 to 0.07).
Researched 2026-12-01 (thirty-fourth standing agent, pass 37): code on `OpenTES3` (`acc6329cf`); all 678 particle
systems in the three retail BSAs read with a scratch census (`gfxah/census.mjs` in the scratchpad, on the
`mesh-cost.mjs` NIF parser: inherited material, alpha, vertex-colour and texturing properties per particle shape,
the `NiBSParticleNode` flags, the controller and colour keys); placements and cell `AMBI` colours from the ESMs
(`gfxah/place.py`); 18 effect textures decoded (`gfxah/dxt2.mjs`); upstream history from OpenMW PR #2781 and issue
#4954. Nothing in the repo. No harness run, no frames: the frame poses are in the how-to.
Related: `smoke-steam-plumes-lit-wind-distance.md` (SM1, SM2, SM5), `fire-flames-candles-torches.md` (FL1, FL4),
`effects-spells-in-depth.md` (S4), `effects-blood-hit-splats.md`, `storms-ash-blight-particles-veils.md` (AS6),
`particles-soft-fade-size-eye.md` (the same 678 shapes from the fade side), OT3-1110 (RGBA16F scene).

## Today

### How a particle is lit (one formula for all of them)

- `nifloader.cpp:1469` calls `applyDrawableProperties(..., hasVertexColors = true)` for every system: the material's
  colour mode is `AMBIENT_AND_DIFFUSE` (the per-particle colour keys scale ambient and diffuse), unless the NIF has an
  `NiVertexColorProperty` "source ignore" (243 systems; colour mode OFF, the material colours only, as vanilla). An
  `NiVertexColorProperty` with lighting mode "emissive" would zero ambient and diffuse (`nifloader.cpp:2862-2868`);
  **no retail particle system uses it** (all 243 properties are `0, 1`: ignore, emi+amb+dif).
- `objects.vert`/`objects.frag` (`@particle`, `forcePPL = 0` at `shadervisitor.cpp:780`, so per vertex):
  `lighting = diffuse * (sun Lambert + point lights) + ambient * (sun ambient + point ambients) + emission`, then
  `texture * lighting`. The page sets `clamp lighting = false` (`play/index.html:3419`) and
  `particle point lighting = true` (`:3411`).
- **The normal is `(0.3, 0.3, 0.3)` in the system's space** (`particle.cpp:107-118`). This is vanilla's own value:
  OpenMW PR #2781 (2020, fixing bugs #3676 and #4949) took it from a Direct3D trace of the original engine, which "had
  the particle normals set to (0.3, 0.3, 0.3) in model-space". So the yaw dependence the plumes note found (SM2) is
  faithful, not a port bug; changing it is a realism choice.
- Spell effects get a white ambient: `Animation::addEffect` and `EffectManager::addEffect` call
  `configureSunAmbientOverride(1,1,1,1)` ("Morrowind has a white ambient light attached to the root VFX node",
  `animation.cpp:1826`, `effectmanager.cpp:64`). Bolts carry their own light with ambient 1 (`projectilemanager.cpp:285`).
  **Nothing else does**: particles inside a creature's own model, an activator or a static are lit by the room.
- Weather puffs (`ashcloud.nif`, `blightcloud.nif`, `snow.nif`, `blizzard.nif`) take `simpleLighting` (sun and
  ambient, no lamps); in a storm the node is turned toward the storm direction (`sky.cpp:555-562`), so the fixed normal
  follows the wind: the puffs' sun term depends on which side of Red Mountain you stand.

### The census (678 systems in 272 NIFs)

| | systems | emission 0 | 0 < E < 0.5 | E >= 0.5 |
|---|---|---|---|---|
| additive (`SRC_ALPHA, ONE`; one `ONE, ONE`) | 474 | 380 | 6 | 88 |
| alpha-blended (`SRC_ALPHA, INV_SRC_ALPHA`; 8 `SRC_ALPHA, DST_ALPHA`, which the loader draws additive) | 204 | 109 | 14 | 81 |

Local-space (`NiBSParticleNode` flag 0x80): 402; world-space 274; 2 with no particle node. By what they are and who
owns the fix:

| class | systems | lit today by | defect | owner |
|---|---|---|---|---|
| flames on lights (`l\`, candles, lamps, braziers) | 164 additive (138 E0, 26 E >= 0.5), 50 alpha (smoke, ash) | their own lamp, 0-10 units away, unclamped | flame colour clips to yellow-white | FL1, FL4 |
| smoke and steam plumes (`x\ex_volcano_steam`, `chimney_smoke*`, lava vents and rivers, `active_akhul_steam`, `lavasteam`, `ex_lavasteam00`, Sotha Sil's `act_sotha_fabsteam`, `act_poison_steam`) | ~25 alpha, E 0.5-1.0 | emission | glow at night, no dusk colour | SM1 (add the last four NIFs to its list) |
| spell effects (`e\`, `w\magic_target*`, `vfx_default*`) | 138 (83 add + 32 alpha in `e\`, 17 in `w\`, 6 at the root) | white ambient + sun + emission, unclamped | 1.5-3x the texture, colour bleached (below) | **FL1** (its clamp is for every particle) |
| **self-lit creature and activator effects** | **65** additive in 20 NIFs, 61 with E 0 (list below) | the room: cell ambient and cell sun | **4-22% of their texture in their tombs** | **GL1 (new)** |
| lit receivers: dust, cave-pool steam, fire ash, blood, weather puffs, centurion steam | ~150 (alpha E0/E < 0.5, and additive E0 steam over pools) | sun and lamps through the fixed normal | brightness by yaw, not by view | SM2 widened (**GL2**) |

### The self-lit class (GL1's list), measured

Every one is additive; 61 of the 65 have emission 0 (the other four are the summons' and Karstaag's flame cores,
already emissive), 43 have "source ignore" (material colours only). Placements are the
direct ones in the ESMs (levelled lists add more: bonelord 7 lists, atronachs 6-10, ancestor ghost 5, Ascended
Sleeper 10); "ambient" and "sun" are the median cell `AMBI` lumas (0-255) of the interiors that hold them.

| model | systems | texture (alpha-weighted colour) | placed | ambient / sun | lighting today (amb + sun x Lambert) |
|---|---|---|---|---|---|
| `r\atronach_fire` | 4 | `tx_firealpha00` (222,104,0) | 13 in, 1 out | 10 / 46 | 0.91 x 0.04 + 0.18 L = **0.04-0.22** |
| `r\atronach_frost` | 2 | `tx_frostalpha00` (234,232,240) | 19 in | 15 / 34 | 0.05-0.19 |
| `r\atronach_storm` | 1 | `tx_stormalpha01` (83,44,177) | 12 in, 1 out | 26 / 27 | 0.09-0.20 |
| `r\ancestorghost` | 4 | `TX_Death_Blight00/01` | 17 in, 1 out | 14 / 23 | 0.05-0.15 |
| `r\bonelord`, `r\bonewalker` | 2 + 1 | `TX_Death_Blight*`, `Tx_BoneWalker_greenglow` | 8 in | 10 / 22-31 | 0.04-0.16 |
| `r\ascendedsleeper` | 4 | greenglow, `TX_Death_Blight01` | 13 in | 10 / 21 | 0.04-0.12 |
| `r\dwarvenspecter` | 2 | `tx_alpha_mist00` (198 grey) | 7 in | 20 / 30 | 0.07-0.19 |
| `r\dagothr` (Dagoth Ur's aura) | 8 | `TX_Dagoth_*Alpha` (139,75,81) | 2 in | 28 / 164 | material ambient **0.1**: 0.01 + 0.64 L (dark unless the cell sun hits the fixed normal) |
| `r\heart_akulakhan`, `i\active_dag_port10` | 10 + 2 | fire heart, sparks, mist, `tx_alpha_heart00` | 1 + 1 | 28 / 164, 12 / 10 | 0.11-0.75; 0.05-0.09 |
| `i\in_strong_portal_chamber` (Propylon) | 4 | `tx_alpha_bolt00` | 20 in | 15 / 21 | 0.06-0.14 |
| `i\bm_ka_bluefire` (Castle Karstaag) | 2 | `Tx_BM_karstaag_firealpha` (35,106,105) | 20 in | 15 / 34 | 0.06-0.19 |
| `x\ex_gg_particles_01` (Ghostfence) | 1 | `tx_waterfall_mist_01` (204,231,219) | 132 out (ACTI) | weather | Clear night 0.13 + night sun x L; Ashstorm night 0.16 + ... |
| `amalexia_summon`, `spriggan_summon` (+ its `x` twin), `smoke_green`, `f\active_blight_small/medium` | 3 + 6 + 6 + 1 + 2 | summon sparks and glows, green glow, `tx_alpha_bolt00` | 1 + script-spawned | 62 / 62 for Almalexia | room-lit |

So a fire atronach in a Kogoruhn hall or an ancestral tomb shows its flames at 4-22% of their colour (plus whatever
lamp is within its radius), an ancestor ghost's blight wisps at 5-15%, and the Propylon chamber's lightning at 6-14%:
additive sprites that weak are close to invisible. The particles are local to the creature's bones, so the fixed
normal turns as the creature walks and swings, and the Lambert half of the sum (the larger half in most of these
cells) comes and goes with the animation: the flames pulse with the gait, not with fire. Upstream issue #4954
("Dwarven spectres are too transparent ... much harder to see in dark areas") is this class; it has no fix.

Vanilla lit these the same way (fixed function, the same normal, the same material), so this is faithful, not a port
bug; whether vanilla's were as faint on screen is not settled (#4954's comparison was spoiled by a Night Eye buff).
The direction (realistic, Morrowind recognisable) says: a flame, a ghost's wisp, a lightning arc and a magic
portal are emitters.

### The spell effects: the missing clamp, measured on the textures

With the white ambient, an effect particle's lighting is `vc x (1 + sun x L) + E`. For the 63 spell systems with
E >= 0.5 (36 additive, 27 alpha, among them `magic_cast_conjure`, `magic_hit_conjure`, `magic_cast_ill`,
`magic_cast_alt`, `magic_hit_poison`, `vfx_defaultcast/hit/area`) that is 1.5-2 indoors and up to 3 at noon
outdoors. Vanilla clamped lighting to 1, so it drew exactly the texture. On the web (no clamp) the texture is scaled
and clips per channel. At 2x (alpha-weighted over each texture; saturation = 1 - min/max):

| texture | colour | clipped at 2x | saturation at 1x | at 2x |
|---|---|---|---|---|
| `vfx_summon_glow` (conjuration) | 228,207,145 gold | 100% | 0.38 | **0.07** (white) |
| `vfx_alt_star02` (alteration) | 208,158,209 violet | 89% | 0.25 | 0.09 |
| `vfx_greenball` (illusion hit) | 152,220,164 green | 97% | 0.34 | 0.09 |
| `vfx_ill_flare01` (illusion cast) | 118,209,120 green | 100% | 0.55 | 0.30 |
| `vfx_fireglow` (destruction hit) | 247,201,152 amber | 100% | 0.39 | 0.12 |
| `vfx_blueglow` (frost hit) | 102,101,165 blue | 89% | 0.41 | 0.25 |
| `vfx_poisoncloud04` (poison) | 90,132,28 green | 61% | 0.79 | 0.76 |
| `tx_particlesmoke` (default cast smoke) | 223 grey | 100% | 0.01 | 0.00 |

The school colours that tell a player what was cast (gold summon, violet alteration, green illusion) come out nearly
white. FL1 (the fire note: clamp particle lighting to 0..1, keep `clamp lighting = false` for the rest) restores them
exactly; FL4/S4 later turn the clamp into an HDR gain. No new proposal: this is FL1's evidence for the spell side,
and FL1's test should include it (how-to step 4).

### The fixed normal on the other classes (the SM2 question)

- **Blood** (`bloodsplat*.nif`, world-space): the normal is fixed in world space (east-north-up), so outdoor blood is
  sun-lit in the morning and ambient-only from ~15:50 (the plumes note's unrotated case); with emission 0.2-0.57 the
  night look is the blood note's (a faint self-lit red).
- **Weather puffs**: local to the storm-rotated node, so on a Red Mountain ring the lit and unlit sides swap with
  your position around the mountain (ash puffs sun-lit to one side of Ald'ruhn, not the other).
- **Cave-pool steam** (`f\furn_moldcave_pool00`: 93 placements, 24 in Urshilaku's Astral Burial; `furn_pycave_pool00`
  13; mud, lava and bone pools): additive E0 steam over pools, lit by ambient 14-42 and the cell sun: faint, and
  pulsing by placement yaw. It is steam, so it stays lit (GL2), not glowing.
- **Steam centurions and centurion spheres** (`r\steam_centurions` 9 systems, `r\sphere_centurions` 7, world-space
  `tx_smokealpha00`, E0): the normal is fixed to the world's north-east-up whatever the centurion does, so its
  exhaust is lit by a lamp only when the lamp lies on that side of it, and goes dark as it walks past the lamp.

## Findings

1. **65 self-lit effect systems are lit like walls** (emission 0, no white-ambient override because they are part of
   a creature or activator model), and their homes are the game's darkest interiors (median ambient luma 10-28 of
   255): fire, frost and storm atronachs, ancestor ghosts, bonelords and bonewalkers, Ascended Sleepers, dwarven
   specters, Dagoth Ur, the Heart, the Propylon chambers, Karstaag's blue fire, the Ghostfence. They draw at 4-22% of
   their texture, pulsing with the animation. Free to fix at load.
2. **Spell effects lose their school colours** to the unclamped sum (white ambient + emission + sun): 1.5-3x the
   texture, saturation 0.25-0.55 down to 0.07-0.30. FL1 fixes it; this is measured evidence for FL1's priority.
3. **The fixed normal is vanilla's** (PR #2781's D3D trace), so SM2 is a deliberate departure; it also mis-lights
   blood, weather puffs, cave-pool steam and centurion exhaust, not only the plumes.
4. **The Ghostfence sparkle** (132 ACTI placements, 80 live particles each) exists only in the active grid (paging
   drops it, `objectpaging.cpp:208-211`), like the plumes: from Ald'ruhn or Maar Gan at mid/high view distance the
   fence pylons stand with no shimmer between them.
5. No retail particle uses `NiVertexColorProperty` lighting mode "emissive", so the engine's existing emissive-only
   path (`nifloader.cpp:2862`) is the ready-made switch for GL1.

## Proposal

### GL1 (P1, free, every tier): self-lit effects are emitters

For the 65 systems above (a curated list, not a rule: additive E0 also covers the cave-pool steam and the centurion
exhaust, which must stay lit), the loader treats the system as lighting mode "emissive" with an emission level `g`:
ambient and diffuse zero, emission `g x white`, so `lighting = g` and the sprite shows its texture (times `g`)
whatever the room, from every side, with no pulse. Levels: `g = 1.0` for fire, lightning, portals, the Heart, the
Ghostfence and Karstaag's fire; `g = 0.7` for ghosts, specters, bonelords and Sleepers (translucent wisps should not
read as lamps); Dagoth Ur's aura `0.8`. With FL1's clamp nothing exceeds the texture. Morrowind recognisable: these
are the same sprites, now visible as the game's art meant; the atronach's fire also stops pulsing with its gait.
Optional, high tier only, for the four atronachs and the Heart: a small point light at the creature (fire atronach
`(1.0, 0.55, 0.2)` radius 192, frost `(0.6, 0.8, 1.0)` 160, storm `(0.6, 0.5, 1.0)` 192, flickering with
`FlickerSlow`), so the creature lights the floor it walks on; it costs one light-list slot where they stand.

### GL2 (P2, free, every tier): SM2's scatter for every lit alpha particle

Widen the plumes note's SM2 (the view-dependent Henyey-Greenstein term replacing the fixed-normal Lambert for the
sun) from the smoke class to every particle system that is neither glow (GL1) nor flame (FL1) nor spell effect: the
cave-pool steam, blood, fire ash and smoke, centurion exhaust, dust, and the weather puffs (`simpleLighting`). Lamps
keep their Lambert against the fixed normal (a lamp is close and the normal is a stand-in either way), or take the same
scatter with the lamp's direction (one more dot product per light; per-vertex, so cheap). Brightness then follows the
view and the sun, not the editor's yaw or the storm's direction.


**As written on 2026-12-25 (OT3-1320, `?evenlight=1`, off, not run):** not the scatter but what chimney smoke has since OT3-1296, a normal
that points to the sky, worked out on the CPU for each draw (twelve multiplications), so no shader and no bake. Left out: flames and
all else that is added to the picture but the steam of the five cave pools; `meshes/e/` and `meshes/w/` (their own white light);
`meshes/l/` (the smoke of a lamp stands over its light, which a normal to the sky would turn away from). Indoors the place to look is
Urshilaku, Astral Burial, from the door to Karma Burial (3093, 6393, 12801): the pools to the east (yaw 109, pitch 10; turned 268
and 326 degrees) against those to the west (yaw 238, pitch 10; turned 40 and 97).

### GL3 (P2, mid and high): the Ghostfence sparkle past the grid

SM5's card path (the plumes note) for `x\ex_gg_particles_01.nif`: instead of dropping the system in the paged copy,
emit one vertical additive card (the system's emitter box, `tx_waterfall_mist_01`, V scrolled at the emitter speed,
GL1's `g = 1.0`, faded in over the last 1,024 units inside the grid edge). 132 placements, a few merged draws per
chunk.

## How-to

1. **Class entries.** In `files/data/meshfixes/meshfixes.yaml`, `particle: {class: glow, level: g}` for:
   `r\atronach_fire.nif`, `r\atronach_frost.nif`, `r\atronach_storm.nif` (1.0); `r\ancestorghost.nif`,
   `r\bonelord.nif`, `r\bonewalker.nif`, `r\ascendedsleeper.nif`, `r\dwarvenspecter.nif` (0.7); `r\dagothr.nif` (0.8);
   `r\heart_akulakhan.nif`, `i\active_dag_port10.nif`, `i\in_strong_portal_chamber.nif`, `i\bm_ka_bluefire.nif`,
   `x\ex_gg_particles_01.nif`, `amalexia_summon.nif`, `spriggan_summon.nif`, `xspriggan_summon.nif`,
   `smoke_green.nif`, `f\active_blight_small.nif`, `f\active_blight_medium.nif` (1.0). Parse it in
   `components/nif/meshfixes.cpp` beside the plumes note's `smoke`/`lavasteam` classes (one `particle` block, three
   class values). Test: `components-tests` reads the yaml and the 20 names (pure parser test).
2. **GL1 in the loader.** In `nifloader.cpp:handleParticleSystem`, before `applyDrawableProperties` (`:1469`), when
   the system's class is `glow`: push a synthetic property list ending in an emissive-only override, or after the
   call fetch the system's `osg::Material`, copy it (`shareAttribute` caches it), set ambient and diffuse RGB to 0
   (keep diffuse alpha: the fade lives there), emission to `g`, and colour mode `EMISSION` when the system has colour
   keys (so a colour-keyed glow keeps its keys as emission), `OFF` otherwise. No shader change. WebGPU: the same
   material uniforms reach the WGSL permutation; nothing to mirror. Test: a gtest that loads a minimal NIF with an
   additive E0 system and a `glow 0.7` fix and checks the material (ambient 0, diffuse.rgb 0, emission 0.7, diffuse.a
   kept).
3. **GL1's optional light (high only).** In `CreatureAnimation`'s constructor, for the four atronach models and the
   Heart (a five-entry table keyed by model, not the yaml), add a `SceneUtil::LightSource` as `addExtraLight` does
   for NPC-carried lights, behind a `[Shaders] web creature glow lights` setting the page sets on high only.
4. **Frames (a new s1280 page, or s1281's spawn style with `placeatpc`).** Poses, each at night where outdoors:
   (a) `Andrano Ancestral Tomb` with `placeatpc ancestor_ghost 1 256 0` facing it from 300 units: the ghost's box mean
   luma today vs GL1 (expect a rise from ~5-15% to ~60-70% of the texture's luma); (b) `Kogoruhn, Bleeding Heart` with
   `atronach_flame` walking (8 frames over 2 s: today the flame-box luma varies with the gait; after GL1 the
   coefficient of variation under 10%); (c) a Propylon chamber (`Andasreth, Propylon Chamber`): the platform's
   arcs visible (box max luma over 150); (d) the Ghostfence from 600 units at 23:00 Clear and from 6,000 units (GL3:
   cards present on mid/high, none on low). **FL1's spell check**, same page: cast a summon and an illusion spell at
   noon outdoors in Seyda Neen and indoors (`placeatpc`-free: the player casts) and read the cast-effect crop's
   saturation (today about 0.07-0.3; FL1's target within 0.05 of the texture's own 0.34-0.55).
5. **GL2.** In the plumes note's step 2 shader path, make the class test `particleClass != glow && != flame && !VFX`
   (the loader sets class `lit` by default for every particle system without another class; `Mask_Effect` systems are
   tagged `vfx` by `addEffect`), and route `simpleLighting` weather puffs through it. Frames: the moldcave pool steam
   in `Urshilaku, Astral Burial` from two sides (today the two views differ by the yaw; after GL2 by under 15%), and
   an Ashstorm pose on each side of Red Mountain (Ald'ruhn and Molag Amur) at 15:00: the puffs' mean colour within 15%.
6. **GL3.** As SM5's step 5, keyed on class `glow` plus the Ghostfence name.

Order: GL1 now (free, load-time, independent); FL1 (already filed in the fire note) settles the spell side; GL2 with
SM1/SM2 (one shader change); GL3 with SM5.

**Cost per tier.**

| | low | mid | high |
|---|---|---|---|
| GL1 | none (a material value at load; the same draws) | same | same, plus 1 light per atronach or Heart in view (inside the page's `max lights` 32 per object) |
| GL2 | ~15 ALU per particle vertex (per-vertex lighting): unmeasurable | same | same |
| GL3 | off | ~132 cards around the mountain, merged per chunk: under 0.05 ms | same |

Brighter additive sprites add no fill (same pixels), but where they overlap they clip as the originals did. Memory and
download: none. **Needs:** an engine rebake (C++ loader, yaml; GL2's shader); no peer rebuild (the peer draws nothing).
Licences: the numbers are measurements of the player's own retail files; the (0.3, 0.3, 0.3) provenance and #4954 are
OpenMW's public tracker (GPL-3.0 project; nothing copied). No asset is shipped or re-hosted.
