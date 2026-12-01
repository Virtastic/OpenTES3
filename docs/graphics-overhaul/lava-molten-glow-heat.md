# Lava: molten surfaces that glow past white, light where the artists left none, and heat shimmer

Area: realism track R1 (HDR emissive, bloom) and R3 (heat haze), new subject. Priority: **P2** (L1 with OT3-1110, L2),
**P3** (L3, L4). Researched 2026-12-01 (tenth standing agent, pass 13): every lava mesh and texture in the three BSAs
(NIF material properties and controllers read raw), every placement in the three ESMs with the lights within 800 units
of it, the `LTEX`/`VTEX` land texture use, and a contact sheet of the lava textures. No harness frame of a lava cell
exists yet. Related: OT3-1110 (HDR scene), OT3-1107 (bloom), OT3-1071 (light cut), `effects-spells-in-depth.md` S7
(the distortion bin, proven on release 2 by s1020), `fog-exterior-aerial-weather.md`.

## What the data says

**Molten lava is a small set of meshes, already emissive.** 866 placements, half inside (433) and half outside (433):
`in_lava_1024` (359), `in_lava_256` (250), `in_lava_512` (41), `in_lava_1024_01` (24), `in_lava_oval` and
`in_lava_256a` (13): flat planes with two layers, `tx_lava_molten` (256 px DXT1, 78% hot orange, yellow veins) under
`tx_lava_crust` (256 px DXT3, black crust plates with alpha), both on an `NiUVController` (the flow scrolls). Their
`NiMaterialProperty` has **emissive 1.0**, so they draw at full texture brightness whatever the light. Outside, the
same planes fill the Red Mountain craters; the vents (`terrain_lava_vent`, `_ventlg`: 145) are basalt cones
(`Tx_MA_lava`, `Tx_MA_lava07`, both grey rock) with a smoke particle system, whose particles carry the emissive
(0.81-1.0); `ex_ma_cave_entrance_lava` 15, `terrain_lava_pot` and `lavapot_02/03` 13
(emissive 0), the Akulakhan-area spouts and pools 5.

**The interior cells with the most molten lava** are the endgame and the Daedric and Dwemer ruins of the north:
Mzuleft Ruin 36, Bal Ur 36, Berandas Underground 30, **Akulakhan's Chamber 23** (the main quest's last room),
Ularradallaku Shrine 23, Mount Kand Cavern 22, Tel Uvirith Tower Dungeon 20, Indoranyon 19, Sharapli 19 (125 cells
in all, exteriors included).

**Bethesda faked the glow with point lights, and not everywhere.** 572 of the 866 molten placements have a light within
800 units, mostly the dedicated red ones: `lava_light_700` (radius 700, `240, 13, 13`) 207 times,
`lava_light_500` (500, `194, 27, 18`) 182, `lava_light_300` 87, `lava_light_300_01` 56, `red_1000` 67,
`lava_light_flicker` (400, flickering) 48. **294 placements (34%) have no light near them**: the lava glows itself but
lights nothing around it, so a pool sits in a dark cave like a picture of lava.

**The black land of Red Mountain is cooled basalt, not lava.** 13 `LTEX` land textures carry "lava" in their name
(`MA_lava*`, `lavacrust*`), on 13,611 of 330,752 land tiles (4.1%) in 207 cells (Molag Amur, Red Mountain, the
Ashlands). On the contact sheet all are grey-black rock; only `MA_lava04` (368 tiles) has faint red cracks. The land
is right as it is: it must stay lit like rock.

**What 8-bit does to the molten texture.** Emissive 1 means the lava's final colour is its texture colour, clamped at
1, plus any light (the red lights near it push it toward flat red). The yellow veins (luma over 200) and the orange
body (luma about 130) end up 1.5x apart: it reads as orange paint. In life molten basalt at 1,100-1,200 C is about
three orders of magnitude brighter than the lit rock around it; a game only needs it to stay above the tone curve's
shoulder so the veins go yellow-white and bloom, while the cooler orange stays saturated.

## Proposal

**L1 (P2, with OT3-1110). Molten surfaces in HDR.** A material class `molten` for `tx_lava_molten`, the crust's
transparent gaps and `tx_lavaspark`: in the HDR scene, emissive times
`1 + 2.5 * smoothstep(0.45, 0.95, luma(tex))`, so the orange body stays near 1.2-1.5 and the veins reach 3-3.5. Under
the filmic curve (E4's rule: identity up to 0.88, then a shoulder) the body keeps its orange and the veins roll to
yellow-white; on the high tier OT3-1107's bloom picks up the veins only (its threshold above 1). The crust plates stay
dark (their alpha is opaque black). Nothing changes in 8-bit: L1 ships with OT3-1110, never before.

**L2 (P2). A light for every lava pool that has none.** At cell load, for each molten placement with no light within
800 units, add a point light at the plane's centre, 64 units above it, with Bethesda's own lava values by plane size:
`in_lava_256` radius 300, `in_lava_512` 500, `in_lava_1024` 700 (the `lava_light_300/500/700` pattern), colour
`240, 60, 20` (a little more orange than the artists' red: that red was chosen for the 8-bit clamp), and the slow
flicker of `lava_light_flicker`. 294 lights in 125 cells, at most a few per cell; they go through the light cut
(OT3-1071) like any other light. The pools then light their caves, and the player's shadow-side faces go orange
near lava. Where the artists placed a light it stays as it is.

**L3 (P3, high tier). Heat shimmer over molten lava.** A second, invisible copy of each molten plane 40 units above it,
drawn into the distortion bin S7 already proves (a scrolling noise normal, strength 0.004 in screen UV), fading
from 0 at 2,048 units to full at 512, and stronger at grazing angles (`1 - |dot(viewDir, up)|`): looking across a
crater, the far rim wobbles; looking down into a pool, almost nothing. Off below high.

**L4 (P3). The basalt cracks at night.** `MA_lava04`'s red crack pixels (red chroma over 0.25, found at load) take a
faint emissive (0.15, so they glow only once the sun is down) on its 368 land tiles. Small, but Red Mountain at
night is otherwise a black slope. Needs the terrain's per-layer emissive, which the single-pass terrain
(OT3-1073) makes easy and the current per-layer passes make costly: wait for OT3-1073.

**Not proposed:** a fluid simulation or flowing lava geometry (new art, and the scrolling crust is Morrowind's look);
real light from the land textures (they are cold basalt); a separate lava "volumetric glow" pass (L1 plus bloom does it).

## How-to

Files: `files/data/materials/materials.yaml` (the class table of `materials-pbr-lite.md`), its loader beside
`components/nif/meshfixes.cpp`, `components/shader/shadervisitor.cpp` (the class define), `files/shaders/compatibility/objects.frag`
and its `fsroot/resources/shaders/` mirror, `apps/openmw/mwrender/objects.cpp` (cell-load lights, like the windows
note's W2), `components/sceneutil/lightmanager.cpp` (nothing new; the cut handles the extra lights), the distortion
bin of the effects note (S7), `wasm-build/webgpu/permutations.mjs`, `play/index.html` (`?lava=0`), `wasm-build/drawup.mjs`.

1. **L1, data:** `materials.yaml` class `molten: {textures: [tx_lava_molten, tx_lava_crust, tx_lavaspark], hdrBoost:
   2.5, lumaLo: 0.45, lumaHi: 0.95}`. The loader sets `@webMolten` and the two uniforms on any StateSet whose base
   texture is in the list (the vents' basalt and their smoke are not in it).
2. **L1, shader:** in `objects.frag` under `#if @webMolten`, after the emissive term:
   `float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); emissive *= 1.0 + hdrBoost * smoothstep(lumaLo, lumaHi, l);`
   and do not clamp the result (the HDR target of OT3-1110 holds it). In the 8-bit target the define is off. WebGPU:
   the define in `permutations.mjs` and the fragment block.
3. **L2:** in `Objects::insertModel` (or the cell-load pass the windows note uses for W2), keep a per-cell list of
   molten placements; after the cell's references are in, for each one with no `ESM::Light` reference within 800
   units, attach a `SceneUtil::LightSource` with the values above and `lava_light_flicker`'s flags (the "flicker slow"
   bit, 64). Tag the light so telemetry can count it. Host test: a table test of the rule (plane model to radius;
   "a light within 800" by the 3-D distance; the artists' lights win).
4. **L3:** at load, give each molten plane a child copy (same geometry, offset 40 on z) in the distortion bin with S7's
   noise normal and the fade above as uniforms; only when `[Shaders] web heat haze = true` (page: high tier).
5. **Settings:** `[Shaders] web molten hdr` on wherever OT3-1110 runs; `web lava lights` on every tier;
   `web heat haze` high only. Page switches `?lava=0` (all three off) for the A/B.
6. **Test:** add two poses to s1280's draw-up (`wasm-build/drawup.mjs`): `akulakhan` (Akulakhan's Chamber, facing the
   lava, interior) and `red-mountain-crater` (an exterior crater rim at 12:00 and 23:00, Clear), plus a Mount Kand
   Cavern pose for an unlit pool (one of the 294). Run `?lava=0` against default. **Pass:** with OT3-1110, the molten
   pixels' 99th percentile luma above the 8-bit run's and the vein pixels whiter (saturation down at least 20%), the
   body pixels' hue within 5 degrees; at the unlit pool, the cave wall within 400 units at least 15 levels brighter in
   red than `lava=0`; no change at all more than 800 units from any lava; in the heat-haze run, two frames 1/10 s
   apart differ only over and just behind the lava.

**Cost per tier:** L1: about 5 ALU on molten pixels only (a few percent of the screen in a lava cell; nothing
elsewhere); every tier that has OT3-1110. L2: 294 extra lights in 125 cells, at most 4-6 in one cell; each costs what
any light costs under the cut (no extra pass). L3: one transparent plane per molten placement in view into the
distortion pass, about 0.1-0.3 ms at 1080p on an integrated GPU when a crater fills the screen; high tier only. L4:
waits for OT3-1073. Download: none (no art). Licences: none (our own rules on the player's own data). **Needs:** an
engine rebake (loader, objects, shaders on both renderers); no peer rebuild (the peer does not render).
