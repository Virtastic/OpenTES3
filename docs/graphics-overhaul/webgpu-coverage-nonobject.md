# WebGPU coverage: terrain, water, sky, groundcover, spell VFX, post-processing (pass 307)

> **Rebuild (pass 328): smaller, step by step.** Ground leaves it in step 2, plants and effects in step 3; water, sky and post-processing stay.

OT3-1065, notes only. This pass runs the same check as pass 306 ([`webgpu-permutation-scan.md`](webgpu-permutation-scan.md)) on
everything that is not an ordinary object. Question: on the hotfix 15 defaults (real water, HDR, SSAO, volfog on
mid/high, generated normals 1/2, bloom), which runtime shader keys does `wasm-build/webgpu/permutations.mjs` miss?
On WebGPU a missing key means "[gpu] wgsl miss" and the draw is skipped.

Method: I read the engine code that builds each program's define map (terrain/material.cpp, esmterrain/storage.cpp,
water.cpp, sky.cpp, groundcover.cpp + shadervisitor.cpp, postprocessor.cpp, renderingmanager.cpp global defines,
fx/pass.cpp through `assembleTechnique`) and compared it with `permutations()` and `GLOBAL_DEFINE_SETS`.
For the spell VFX, pass 306's scanner (copied to the scratchpad and given a name filter) read the retail BSAs again,
limited to `meshes\e\` (55 files, 355 drawables), `*magic*` (45/295), sky meshes (9/28) and bolts (22/40), and diffed
the results against the `objects.vert` keys. Head `79a3714f8`.

## Verdict

At the defaults, terrain, water, sky, weather particles and the post chain are **fully covered**. The real gaps are:
three spell-VFX keys (a subset of pass 306's ten), conditional groundcover keys, and the bloom pass when the player
edits it. Ranked by player exposure:

| # | Gap | Who sees it | Draws lost | Fix |
|---|---|---|---|---|
| 1 | Frost Shield / Lightning Shield VFX: additive + darkMap@1, UV-animated `0,1` | every tier; common mid-game shield spells, cast on self and by NPCs | the shield shell (1 drawable each; the particles still draw) | add key A |
| 2 | Alteration area effect `magic_area_alt.nif`: additive + envMap@3, TexMat on unit 0 only | every Alteration area spell (rare in vanilla play) | 8 of its drawables, i.e. the whole ring | add key B |
| 3 | Mysticism area effect `magic_area_myst.nif`: additive + darkMap@1, static | every Mysticism area spell (rare) | 3 drawables | add key C |
| 4 | Bloom (`bloomlinear.omwfx`, mid/high + HDR): all 6 uniforms are **static**, so they are baked as `const` | only a player who edits bloom in the post-processing HUD | an edited value recompiles the pass, the hash misses and the chain falls back to the blit copy (no SSAO, god rays or adjustments that frame on) | mark the uniforms `static = false` (preferred), or accept it |
| 5 | Groundcover with generated normals: `groundcover` + alpha GEQUAL + `normalMap` RG8 (`reconstructNormalZ=1`), plus gloss on high | nobody by default (`[Groundcover] enabled = false`; `?grass=1` / grass mods only) | all grass on mid/high once the maps are ready | add keys D and E with the groundcover work |
| 6 | Water realism together with the 512 ripple map | low with `?caustics=1` / `?foam=1` / `?uwcolor=1` only (QA) | water | add keys F, or leave as QA-only |

Each of 1-3 is already among pass 306's misses ("additive+dark static and `0,1`", "additive+env UV-animated").
This pass ties them to named spells, which makes them the highest-exposure part of that list: a missing shield shell
is visible every time the spell is cast.

## What is covered (checked, no change needed)

- **Terrain, retail data, generated normals off:** the grouped path (`terrain_layers.frag`, 1-4 layers, last pass
  or not) and the single-layer chunk (`last layer`) are covered, and so is the distant composite (`blendMap` 0/1).
- **Terrain with generated normals (mid/high, OT3-1157):** once a layer's RG8 map is ready, `groupedLayersApply`
  refuses (some layer has `mNormalMap`), so the chunk takes the per-layer path with `normalMap=1 reconstructNormalZ=1
  parallax=0 specularMap=0`. The keys are `normal(rg)` (one layer), `normal(rg)+blend middle layer` (base and middle
  layers) and `normal(rg)+blend` (last). All three are in the list. A chunk whose maps are only partly ready mixes
  these with `blended layer` / `blended last layer`, which are also listed. The generated gloss (level 2) does not
  reach terrain: storage.cpp sets `mSpecular` only from a `_spec` file.
- **Cleanup, not a gap:** `blendMap` is `!blendmaps.empty()` for *every* layer, and storage gives one blendmap per
  layer, so a multi-layer chunk's base layer is `blendMap=1 writeNormals=0` (the `blended layer` key). The
  `base layer`, `base layer normal`, `base layer normal(rg)` and `base layer specular` keys (`blendMap=0
  writeNormals=0`) are never produced. They cost corpus bytes but are harmless; drop them or keep them as insurance.
- **Parallax / specular terrain:** mod data only (`_nh` / `_spec` files). Listed.
- **Water:** the define map (water.cpp:852-892) is `waterRefraction` x `webWaterRealism` x ripple layout x
  `reflectionBlurEnabled`. Defaults: mid/high = 1024 + realism; low = 512 without realism. Interiors (geometry
  reflection) use blur 1; exteriors at reflection detail 0 use blur 0 (OT3-1692). Every combination the tiers
  produce is listed, with and without refraction (`?norefr=1`). Underwater has no shader variant: the fog and colour
  are uniforms. The Options toggles (sunlight scattering, wobbly shores, rain ripple detail) are pass 305's gap 1, not
  repeated here.
- **Volumetric fog / aerial haze (OT3-1186):** a uniform (`aerialHaze`, renderingmanager.cpp:506) read in fog.glsl.
  It adds no define, so no new key.
- **Sky:** sky.cpp:377-380 builds one program (`textureMatrixUniforms=0`, listed). All 28 drawables in the retail sky
  meshes match listed object keys.
- **Weather particles:** rain, and the NIF snow/ash/blight effects: the four `weather particle*` keys.
- **Spell particles and bolts:** every `NiParticleSystem` in `meshes\e\` and every bolt mesh matches `particle` /
  `particle additive` / `additive` (UV animated). Bolts: 40/40. Spell VFX overall: 342 of 355 drawables (96.3%).
- **Post-processing:** each omwfx pass is compiled from the tree with `OMW_NORMALS 0` and `@hdr` from the technique's
  own flag, so the scene HDR switch does not touch it. The default chain (`ssao`, `godrays`, `bloomlinear`,
  `adjustments`, then `edgeaa`) and `internal_distortion` are all covered. SSAO, god rays, eye adaptation and
  adjustments declare every uniform `static = false`, so HUD edits stay uniforms. The engine-side HDR passes
  (`luminance`, `luminance resolve`, `hdrExposureTime` 0.9) and the ripple fragments (1024/512) are listed;
  `sceneDither` 0/1 and `pbrLite` 0/1 are in `GLOBAL_DEFINE_SETS`.
- **Global define gaps (max lights, groundcover distance, Options toggles):** see pass 305. Groundcover's
  `groundcoverFadeStart/End` follow `[Groundcover] rendering distance`. The page never writes it (it stays 6144), but
  a player's saved settings.cfg could change it, which would change every groundcover key (same class as pass 305
  gap 1).

## The exact keys to add (permutations.mjs)

Labels follow the existing style. **A-C** are object materials:

```js
// OBJECT_MATERIALS (pass 307: retail spell VFX, meshes\e\)
'additive+dark': { maps: { diffuseMap: 0, darkMap: 1 }, alphaBlend: true, additive: true },          // C: magic_area_myst
'additive+env': { maps: { diffuseMap: 0, envMap: 3 }, alphaBlend: true, additive: true },             // base of B
// OBJECT_TEXMAT_MATERIALS += 'additive+dark'                                                       // A: frost/lightning shield, texMatUnits -> '0,1'
```

**B** cannot go through `OBJECT_TEXMAT_MATERIALS`: `texMatUnits()` lists every texture unit (`0,3`), but the NIF puts
the UVController on the diffuse only, and the engine lists only units that have a TexMat (`0`). Add it explicitly in
`permutations()`:

```js
program('objects', { ...materialDefines(OBJECT_MATERIALS['additive+env']), textureMatrixUniforms: '0' }, 'objects additive+env (diffuse UV animated)');
```

Make **D/E** (groundcover, only when grass ships) part of the groundcover object:

```js
'grass+normal(rg)': { maps: { diffuseMap: 0, normalMap: 0 }, alphaFunc: GL.GEQUAL, reconstructNormalZ: true },
'grass+normal(rg)+specular': { maps: { diffuseMap: 0, normalMap: 0, specularMap: 0 }, alphaFunc: GL.GEQUAL, reconstructNormalZ: true },
// + '+a2c' twins if [Shaders] antialias alpha test stays on for grass
```

First check that the generated map's UV define for grass is 0 (namesake map on the diffuse's UV set, as for objects'
`alpha-tested+normal(rg)`). A `?shaderlog=1` capture with `?grass=1&genmaps=1` settles it.

**F** (optional, QA-only):
`program('water', WATER(r, true, RIPPLE_LAYOUTS[512], blur), ...)` for r, blur in {0,1}: 4 programs.

**Bloom (gap 4):** add `static = false;` to the six `uniform_float` blocks in `fsroot/resources/vfs/shaders/bloomlinear.omwfx`
(and its upstream copy). This costs one uniform read per tap instead of a constant, about nothing at bloom's
resolution. It needs a rebake. The alternative is to accept that bloom HUD edits drop the chain for that session.

## Cost and risk

- A-C: 3 programs. About 72 KB br each (pass 306's figure) = about 0.2 MB br, and about 15 s of bake. The risk is
  none: these are new keys only.
- D/E: 2-4 programs, only with grass. F: 4 programs, QA only.
- Bloom `static = false`: a WGSL hash change for one pass, on both renderers. A visual A/B is needed (s1068-style),
  but a uniform with the same default value should look identical.
- All of these need an engine rebake (the corpus is baked into openmw.data) and touch `wasm-build/webgpu` and
  `fsroot`, so they belong to a fix agent. Priority: A-C **P2** (a visible missing VFX on a common spell, fold them
  into pass 306's batch), bloom **P3**, D-F **P4**.
- Multiplayer: none. These are client render keys only.

## Evidence

- Scanner runs in the scratchpad: `meshes\e\` 342 hit / 13 miss; `*magic*` 284/11; sky 28/0; bolts 40/0. The misses
  are `frost_shield.nif` and `lightning_shield.nif` (darkMap@1, additive, TexMat `0,1`), `magic_area_alt.nif` (8x
  envMap@3, additive, TexMat `0`) and `magic_area_myst.nif` (3x darkMap@1, additive).
- Engine: terrain/material.cpp:238-250 (grouped-path refusal), :353/:382 (blendmap on every layer), :438-443
  (defines); esmterrain/storage.cpp:690-736 (generated normal, no generated specular); water.cpp:852-892;
  sky.cpp:377; shadervisitor.cpp:440-520 (the namesake/generated maps also reach groundcover through
  `recreateShaders(group, "groundcover", ...)`, groundcover.cpp:577).
- Page: play/index.html TIER table (:3770-3772), the chain builder (:4264-4290), `[Groundcover]` written only with
  `?grass=1` (:3947).
