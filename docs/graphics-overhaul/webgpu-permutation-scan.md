# WebGPU permutation scan: retail NIF materials against the hand list (pass 306)

> **Rebuild (pass 328): obsolete for solid things, step 2.** The list of materials shrinks to the few variants of part material.

OT3-1065, notes only. This is gap 3 of [`webgpu-coverage-gaps.md`](webgpu-coverage-gaps.md): instead of guessing
which NIF material combinations exist, scan the retail meshes and diff them against `OBJECT_MATERIALS` in
`wasm-build/webgpu/permutations.mjs`. Head `dc6428379`, 2026-12-13.

## What was scanned

- Every `.nif` in `play/mwdata/{Morrowind,Tribunal,Bloodmoon}.bsa` (read-only): **7,320 files, 7,318 parsed,
  34,762 drawables** (geometry under a root, collision subtrees left out). Two files failed the block-count check.
- The scanner was a throwaway Python reader (about 150 lines, scratchpad only, not committed). NetImmerse 4.0.0.2 has
  no block sizes, so it finds each block start by its length-prefixed type name and checks the total against the
  header's block count. Then it parses only the records that matter: the nodes and geometry (properties, children,
  effects, controller chain), `NiTexturingProperty`, `NiAlphaProperty`, `NiUVController` and `NiTextureEffect`.
- For each drawable it records the tuple ShaderVisitor builds a key from, following the engine's own rules:
  - **The texture slots and the unit each lands on.** `handleTextureProperty` (nifloader.cpp:2174) binds the enabled
    slots in slot order (base, dark, detail, gloss, glow, bump, decal) to units 0, 1, 2 and up.
    `createProgram` writes `<name>UV = <unit>` (shadervisitor.cpp:691), so the UV define is the **unit**, not the
    NIF uvSet. A child's `NiTexturingProperty` replaces the inherited one.
  - **env.** A node's `NiTextureEffect` puts `envMap` on **unit 3**: `handleEffect` uses a dummy `boundTextures` of
    size 3 (nifloader.cpp:638-641).
  - **Alpha.** `NiAlphaProperty` bit 0 turns on blending. The key is additive when the source is 6 (SRC_ALPHA) and
    the destination is 0 (ONE) (shadervisitor.cpp:620). Bit 9 turns on the alpha test, and bits 10-12 pick the test
    function (0=ALWAYS, ..., 4=GREATER 516, 6=GEQUAL 518).
  - **UV animation.** An active `NiUVController` on the shape lists the units whose uvSet matches its own
    (nifloader.cpp:950-970). These become `textureMatrixUniforms`.
  - **Particles.** `NiAutoNormalParticles` and `NiRotatingParticles` get `particle=1` and soft.
- Not in the key, so not scanned for: vertex colours (`colorMode` is a uniform), skinning (OpenMW skins on the CPU,
  in RigGeometry), material colours and NiFlipController.
- **The diff:** each tuple goes through the real `materialDefines()`, with `textureMatrixUniforms` added when the
  shape is animated, and is compared against every `objects.vert` key that `permutations()` emits (53 distinct
  material keys). Alpha-tested, unblended tuples are also checked with `alphaToCoverage=1` (MSAA). No retail tuple
  needed that check: every tested retail drawable is also blended.

## Result: 23 distinct tuples, 13 covered, 10 missing

**96.8% of drawables are covered (33,648 of 34,762). 1,114 drawables in about 115 meshes have no module.** On
head, a session that sees one of them falls back to WebGL2 (OT3-1787). Before OT3-1787 these meshes were simply
invisible.

### Missing keys, ranked by use

| # | tuple (unit in brackets) | alpha | drawables / meshes | example | likely cause |
|---|---|---|---|---|---|
| 1 | diffuse(0) | **blend + test GEQUAL 518** | **1,007 / 72** | `f\flora_treedead_mh_01.nif` | Trees and flora. The list has blend+test only with GREATER 516 (`alpha-blended+tested`) |
| 2 | diffuse(0) + **env(3)** | none | 54 / 16 | `x\ex_common_dormer_round.nif` | The list's `diffuse+env` puts env on unit 0. The NIF env effect is on unit 3 |
| 3 | diffuse(0) + glow(1), particle | blend | 19 / 9 | `f\xact_bm_firelake00.nif` | Glowing particles (Bloodmoon). No particle+emissive entry |
| 4 | diffuse(0) + **glow(1)** | blend | 10 / 10 | `r\xice troll.nif` | The list's `diffuse+glow` puts emissive on unit 0. A NIF glow slot is always unit 1 or higher |
| 5 | diffuse(0) + env(3), UV anim `0` | additive | 8 / 1 | `e\magic_area_alt.nif` | Spell area effect |
| 6 | diffuse(0) + env(3) | blend | 5 / 2 | `i\in_strong_portal_chamber.nif` | |
| 7 | dark(0) only, particle | blend | 4 / 2 | `i\xact_rockslide01.nif` | A dark map with no base: rock-slide dust |
| 8 | diffuse(0) + dark(1) | additive | 3 / 1 | `e\magic_area_myst.nif` | Spell area effect |
| 9 | diffuse(0) + dark(1), UV anim `0,1` | additive | 2 / 2 | `e\frost_shield.nif` | Frost shield (both units animated) |
| 10 | diffuse(0) + glow(1) | none | 2 / 1 | `wolf\head.nif` | Werewolf head (Bloodmoon) |

Row 1 is the one that matters: dead-tree and flora meshes across the Ashlands, Molag Amur and Solstheim. It
matches the live report of 2026-12-13 ("meshes not loading": `objects.frag`/`objects.vert` misses, OT3-1787).
Rows 2, 4 and 10 are a **unit-number bug in the hand list**, not missing materials: `diffuse+glow` (emissiveMapUV
0) and `diffuse+env` (envMapUV 0) can never come from a retail NIF. The browser captures never contradicted them
because they contain no glow or env NIF key at all. The only `envMapUV=1` key in `captured-keys.txt` is the
pre-OT3-1170 enchant glow.

### Covered tuples (for the record)

| tuple | alpha | drawables / meshes | hand-list entry |
|---|---|---|---|
| diffuse(0) | none | 28,907 / 6,476 | `diffuse` |
| diffuse(0) | blend | 2,371 / 503 | `diffuse` (blend adds no define on the web) |
| untextured | none / blend | 1,149 / 380 and 28 / 24 | `untextured` |
| diffuse(0), particle | additive / blend / blend+test 516 | 469 / 190, 178 / 99, 2 / 1 | `particle additive` / `particle` / `particle alpha-tested` |
| diffuse(0) | additive | 278 / 30 | `additive` |
| diffuse(0) | blend + test 516 | 131 / 53 | `alpha-blended+tested` |
| diffuse(0), UV anim `0` | none / blend / additive | 9 / 8, 55 / 25, 41 / 21 | `(UV animated)` variants |
| diffuse(0) + dark(1) | none | 30 / 16 | `diffuse+dark` |

### NIF-sourced hand-list entries that retail never produces

These come from no retail NIF: `diffuse+glow` (unit 0) with its FORCE_OPAQUE and UV-animated variants,
`diffuse+env` (unit 0) with its FORCE_OPAQUE variant, `diffuse+env+bump`, `diffuse+decal`, `diffuse+gloss`,
`diffuse+detail`, `diffuse+dark+detail+decal`, the alpha-tested **unblended** set (`alpha-tested`,
`alpha-tested greater`, `alpha-tested+a2c`, `+normal`), and `diffuse+normal(parallax)`.
- **Do not delete them blind.** Several have other sources: auto `_n`/`_spec` maps from replacers, the generated
  normal maps (OT3-1157, which adds normalMap to every diffuse, the alpha-tested class included), the doll, mods and
  groundcover.
- They are the first place to look for bytes, though. The glow@0 and env@0 rows are wrong for any NIF and should be
  renumbered rather than kept.

## Proposed change to `permutations.mjs` (for the fix agent; not done here)

1. **Renumber.** Set `diffuse+glow` to `emissiveMap: 1`, set `diffuse+env` to `envMap: 3`, and set
   `diffuse+env+bump` to `{diffuseMap:0, bumpMap:1, envMap:3}`. Do the same in the FORCE_OPAQUE list and in
   `OBJECT_TEXMAT_MATERIALS`. Check `diffuse+env+enchant` too: on a NIF the enchant glow takes the lowest free unit
   (1), not 2.
2. **Add the 10 rows above.** For `blend + test 518`, add GEQUAL siblings of `alpha-blended+tested`: plain, generated
   normal (rg) and `+specular` on high, because OT3-1157 generates for this class. That is the gap-2 cross product.
   Also add `particle+glow`, `blend+glow`, `blend/additive+env@3` (static and UV-animated), `additive+dark` (static
   and `0,1`), the particle dark-only row, and `diffuse+glow@1` unblended.
3. **Better still, commit the tuple list** (the table above, as JSON) and generate `OBJECT_MATERIALS`' NIF part from
   it. Then a mod pack or a rescan is one regeneration, not a hand edit. The scanner belongs in
   `wasm-build/webgpu/tools/` with a unit test against a three-block NIF fixture. Retail data never goes in the repo.

## Corpus size cost

The figures come from [`webgpu-permutation-budget.md`](webgpu-permutation-budget.md): objects.frag is about 38 KB of
WGSL and objects.vert about 11.5 KB, the brotli ratio is about 0.183, the bake costs about 0.3 s per source, and
the global sets are sh{1,2} x pbr{0,1} x dither{1,0} = 8.

- **One material** costs 8 x (38 + 11.5) KB, about **400 KB raw (~72 KB br) and ~5 s of bake**.
- **The 10 missing rows** cost about **4 MB raw, ~0.7 MB br, ~50 s**.
- **With the gap-2 generated-normal siblings** for row 1 (about +3 materials): about **5.2 MB raw, ~0.95 MB br,
  ~65 s**. That is on a base of ~4.9 MB br.
- **Renumbering** costs nothing: the keys change, the count does not.
- **Dropping the retail-unused entries** whose only source is a NIF (decal, gloss, detail, dark+detail+decal,
  env+bump if no replacer uses it) would claw back about 5 materials, ~0.35 MB br. That needs a capture or a mod
  survey first.

## Caveats

- **Block finding is a heuristic** (type-name scan plus a count check). 2 files were skipped and are not
  characterised.
- **Inheritance is approximated.** Properties are inherited by nearest override per type, and the env effect by
  subtree. The scan ignores OpenMW's load-time optimiser (merging statesets does not change keys), the
  `NiTexturingProperty` controller special case (a base texture enabled only by a flip controller), and the hidden
  flag (hidden geometry still gets a program).
- **Only the coordGen SphereMap case is handled for env** (the other coord-gen types are skipped by the engine). All
  retail env effects were assumed to be sphere maps.
- **To confirm on WebGL2:** a `?shaderlog=1` walk through a flora area (the Ashlands dead trees or Solstheim) and a
  Bloodmoon ice troll should show `alphaFunc=518|adjustCoverage=0` and `emissiveMapUV=1` keys. If it does, add the
  capture with `permutations.mjs --add-capture`.

Notes only. No code, bake, sweep, push or deploy. `wasm-build/webgpu`, `play/` and `openmw/` are untouched.
