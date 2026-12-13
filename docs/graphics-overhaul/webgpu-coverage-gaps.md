# WebGPU coverage gaps: shader keys the corpus lacks, texture formats the bridge refuses (pass 305)

> **Partly superseded (pass 310):** finding 1 (Options defines) is fixed by OT3-1794 pins (`2add0d3e2`); finding 7 (miss fallback) by OT3-1787 (`76699fe80`); finding 3 by the permutation batch (pass 306/307 keys). Finding 2 (generated-normal stationary key) is still open.

OT3-1065, notes only. Head `2c3d8de98`. Follows [`webgpu-readiness-audit.md`](webgpu-readiness-audit.md) item 3
(D1 `wgsl miss`, D2 `texture skipped`). Method: read the engine's define producers (renderingmanager.cpp,
shadervisitor.cpp, lightmanager.cpp, water.cpp, settingswindow.cpp + its layout), the page's settings
(`play/index.html`), and the corpus generator (`wasm-build/webgpu/permutations.mjs`: `permutations()` evaluated on the host,
no g++ expansion needed for the key list), then the bridge's upload planner (`scene_logic.cpp` `planUploadRaw`,
`wgpu_scene.cpp` ~1945-2045). Nothing was baked, swept or run in a browser.

How a miss happens: `wgpu_scene.cpp` ~1431 looks a module up by template + hash of the **expanded source**. Any global
or material define that differs from every corpus entry changes the hash, logs `[gpu] wgsl miss` once, counts
`missingModules`, and the draw is skipped. A global define change misses **every** scene shader at once.

## Ranked gaps

| # | gap | who hits it | player-visible effect | fix |
|---|---|---|---|---|
| 1 | **In-game Options change global defines the corpus never has** | any player who touches Options > Video/Lighting/Water once; persisted in user `settings.cfg` (IDBFS), so every later session | the whole world (objects, terrain, water, actors) stops drawing on WebGPU; only GUI/sky left; survives reloads | pin the keys on the web, below |
| 2 | **Generated normal maps (OT3-1157) on stationary objects: no key** | discrete-GPU mid/high once the 2026-12-10 tier defaults ship (`TIER.genNormals` 1/2) | an object whose map finished generating draws nothing the next time it is built (cell reload, revisit): "meshes vanish after a while" | add the permutations, below |
| 3 | **NIF material combinations outside the hand list** | retail meshes with alpha test/blend plus a second slot, UV-animated non-listed materials | individual meshes missing (lanterns, glowing signs, enchanted alpha gear, scrolling effects) | generate the list from a retail NIF scan, below |
| 4 | **Character preview (inventory doll) FORCE_OPAQUE variants missing for enchant glow and generated normals** | every player with an enchanted equipped item; mid/high once gen normals ship | doll parts invisible in the inventory | add the FORCE_OPAQUE 1 variants |
| 5 | Stale captured keys (`wgsl/captured-keys.txt`, 2026-11-24) | nobody (dead weight) | none; they lack `normalMapFollowsDiffuse` etc. and can never match head | re-capture or drop |
| 6 | Textures: BC4/BC5 (RGTC), BC7, 16-bit luminance, RGB float | **mods only**; retail has none | texture skipped (white/missing) on a modded mesh | add BC4/5 native + CPU decode fallback when mods matter |
| 7 | Safety net: a miss draws nothing at all | everyone, for any future gap | invisible geometry instead of a degraded look | nearest-key fallback module |

### 1. Options-driven global defines (top cause)

`files/data/mygui/openmw_settings_window.layout` exposes, and `renderingmanager.cpp` ~1715-1760 turns into
`ShaderManager::setGlobalDefines` (all scene shaders recompiled):

| Option (setting) | define | corpus has | values a player can pick |
|---|---|---|---|
| Max Lights combo (`[Shaders] max lights`, `settingswindow.cpp:766`) | `maxLights` | `32` only | 8, 16, 24, 40, 48, 56, 64 |
| **Lighting "Reset to defaults"** (`onLightsResetButtonClicked`) | `maxLights` | `32` | resets to `settings-default.cfg` **16** (also a WebGL2 regression: the page wants 32) |
| Clustered lighting | `lightingMethodClustered`, `useGPUShader4` | `0` | 1 |
| Force per pixel lighting | `forcePPL` | `1` | 0 |
| Classic falloff | `classicFalloff` | `0` | 1 |
| Clamp lighting | `clamp` | `0` | 1 |
| Particle point lighting | `particlePointLighting` | `1` | 0 |
| Water: sunlight scattering / wobbly shores (`water.cpp:864`) | `sunlightScattering`, `wobblyShores` | `1`/`1` | 0 (water only vanishes) |
| Water: rain ripple detail combo | `rainRippleDetail` | `2` | 0, 1 (water only) |

The page rewrites only `antialiasing` in the persisted user settings (`play/index.html` ~4628); every other value a
player picked wins over the page's defaults for good. No harness scenario changes Options, so sweeps never see it.

**Fix (recommended, no corpus growth):** under `__EMSCRIPTEN__` disable these widgets when the renderer is WebGPU (as
VSync/window mode already are, `settingswindow.cpp` ~481), make the Lighting reset restore the page's values (max lights
32) instead of `settings-default.cfg`, and at boot have the page strip these keys from the persisted user
`settings.cfg` (the `?aa` rewrite is the model) so players already stuck recover. **Alternative:** bake the axes: max
lights x8 alone multiplies every scene key by 8 (see [`webgpu-permutation-budget.md`](webgpu-permutation-budget.md)), so only the
cheap water axes (sunlight/wobbly/ripple detail: water programs only, ~+36 programs) are worth baking.
Telemetry check once the counters from the readiness audit ship: `missingModules` > 0 together with a non-default
`maxLights` in the shader key.

### 2. Generated normal/gloss maps: the stationary key does not exist

`shadervisitor.cpp` ~441-490 binds an auto/generated normal map on unit `texAttributes.size()` and createProgram writes
`normalMapUV = <unit>` (~691); the generated map is RG8, so `reconstructNormalZ=1`. `normalMapFollowsDiffuse=1` and
`textureMatrixUniforms` are set **only** when the diffuse scrolls (`mapFollowsDiffuse`, ~301). The objects.frag list
(72 keys) holds `rz1` only with `normalMapUV=0` (a NIF's own RG map: an auto map can never be on unit 0 beside a
diffuse) and the follows-a-scrolling-diffuse variants (`tm[0]`). Missing, all with `rz1 nf0`, no TexMat:

- `diffuse0+normal1` (level 1, every tier with gen normals: the common case: walls, rocks, floors)
- `diffuse0+normal1+specular2` (level 2 = high: generated gloss)
- `alpha-tested(516/518)+normal1` (+`specular2` on high): grates, fences (the generator's alpha class)
- `diffuse0+dark1+normal2`, `diffuse0+detail1+normal2`, `diffuse0+emissive?`/`glow1+normal2`, `diffuse0+env1+normal2`
  (the auto unit moves past every NIF slot)
- the PBR-lite on/off and shadow-map 1/2 expansions come for free from `GLOBAL_DEFINE_SETS`.

Why nobody saw it: the first visit draws with the diffuse only (the map is not `Ready` yet), and harness scenarios rarely
rebuild a cell after the generator finishes. On WebGL2 the same objects get relief; on WebGPU they disappear.

**Fix:** in `permutations.mjs` add `OBJECT_MATERIALS` entries built as createProgram builds them:
`'diffuse+generated normal (stationary)': { maps: { diffuseMap: 0, normalMap: 1 }, reconstructNormalZ: true }`,
`'+gloss': { maps: { diffuseMap: 0, normalMap: 1, specularMap: 2 }, reconstructNormalZ: true }`, the alpha-tested pair
(GEQUAL and GREATER), and for each existing two-slot material a variant with the auto normal on the next unit.
Better: derive it mechanically: for every OBJECT_MATERIALS entry with a diffuse and no normal map, emit the
"+ auto normal on unit N" and (high) "+ auto gloss on N+1" variants. Until then, keep `genNormals` off for WebGPU
clients (page: `if (renderer === 'webgpu') TIER.genNormals = 0`), which is a one-line, no-rebake-of-the-corpus guard.

### 3. NIF material combinations outside the hand list

`OBJECT_MATERIALS` is a hand-written realistic set, not a product. What retail NIFs can produce but the list lacks
(alpha 516 = GREATER, NiAlphaProperty 0x12ED's test; 518 = GEQUAL):

- alpha-tested (516/518) x {dark, detail, decal, glow/emissive, env}: only `alpha-tested+glow1 (518)` and
  `+normal0` exist. Glowing paper lanterns and signs (Tribunal glow maps with alpha test) are the likely hits.
- alpha-blended / additive x {env, emissive, dark}: none exist (enchanted magic effects, glass with env shine).
- UV-animated (`textureMatrixUniforms`) only for 7 materials (`OBJECT_TEXMAT_MATERIALS`): missing animated
  env, dark, detail, alpha-tested+glow, additive+glow; and multi-unit lists (`0,1`).
- alpha functions other than 516/518 (LESS, LEQUAL, EQUAL, NOTEQUAL, NEVER): rare in retail, present in mods.
- particles: only simple variants; a particle with a second texture slot has none.

**Fix:** a host scan of the retail BSAs (openmw's `niftest`-style loader or a small Node NIF reader over
`play/mwdata`) that records, per drawable, the texture slots + UV sets, NiAlphaProperty blend/test/func, NiTexturingProperty
apply mode, UV controller presence, particle flag; feed the distinct tuples through `materialDefines()` into the
corpus (commit the tuple list, not the data). Expect tens of new programs, not hundreds. Cross-check with a
`?shaderlog=1` capture on a long journey route (s1280 path + Mournhold + Solstheim), and add it with
`permutations.mjs --add-capture`.

### 4. Character preview variants

The FORCE_OPAQUE list (permutations.mjs ~236) has 12 materials. The doll draws the player's equipped items, so it
also needs: `diffuse+enchant`, `diffuse+env+enchant`, `alpha-tested+enchant` (FORCE_OPAQUE 1), `alpha-blended+enchant`
(0), and every gap-2 generated-normal key in FORCE_OPAQUE 1. Fix: add them to that array.

### 5. Stale captured keys

All 15 lines of `wgsl/captured-keys.txt` come from 2026-11-24 captures and lack defines added since
(`normalMapFollowsDiffuse`, `specularMapFollowsDiffuse`, `glowMap`): they expand to sources the head engine never
produces (`nfundefined` rows in the key dump). Harmless bytes in the download; re-capture on head or delete them.

### 6. Texture formats

`planUploadRaw` handles everything retail ships:

| retail source | path |
|---|---|
| DXT1 RGB / RGBA, DXT3, DXT5 (BSA DDS, NiPixelData DXT) | native BC1/2/3 when `texture-compression-bc` and the base is a multiple of 4; else CPU decode to RGBA8 (unaligned, punch-through RGB DXT1, alpha under an RGB internal format, no BC feature: most Android/ARM devices) |
| uncompressed DDS A8R8G8B8 / X8R8G8B8 / R8G8B8 | BGRA/BGR/RGBX conversions |
| 16-bit DDS (565, 1555, 4444 incl. `_REV`) | expanded to RGBA8 |
| TGA/BMP (OSG readers), NIF palettized (nifosg expands PAL8/PALA8 to RGB/RGBA) | RGB/RGBA/BGR(A) UNSIGNED_BYTE |
| luminance, luminance-alpha, alpha | expanded |
| generated RG8 normal maps | RG8Unorm |
| NPOT / odd sizes | fine (CPU-decoded if not a multiple of 4; BC mips below 4x4 copy one whole block) |

Refused ("texture skipped: unsupported pixel format/type"): RGTC1/2 (BC4/BC5: the usual modded normal maps), BPTC
(BC7), `UNSIGNED_SHORT` luminance/RGBA (16-bit PNG/TGA from mods), float RGB (not RGBA/RED/RG), integer formats. None
occur in Morrowind/Tribunal/Bloodmoon; they matter only for mod content. Two retail-relevant cautions, not refusals:
(a) a WebGPU device without `texture-compression-bc` decodes every DXT texture on the CPU (4-8x the VRAM and a
main-thread cost per texture: a slow first load, not missing textures); (b) BC without a stored mip chain stays at
one level (`bc without stored mips`) where WebGL2 also has one level: parity. **Fix for mods:** add BC4/BC5 to the BC
table (native `bc4-r-unorm`/`bc5-rg-unorm`, plus a CPU decode fallback to R8/RG8; BC5 normal maps already route to
`reconstructNormalZ`, so the shader keys exist), and widen UNSIGNED_SHORT 16-bit to an RGBA8 downconversion.

So for the retail game the live "textures not loading" reports are much more likely to be missing **modules** (1-3)
or the readiness audit's other paths than refused formats.

### 7. Safety net

A miss should draw something. In `moduleFor`, when the exact hash misses, fall back to a per-template default module
(objects: the `diffuse` key of the same global set; terrain: `blended layer`) and count it as `fallbackModules`
rather than skip, unless the vertex layout differs. The look degrades (no relief, no glow) instead of a hole in the
world. Small bridge change; needs the global-set hash of the current globals (already computable from the key).

## Order

1. Gap 1 web pin + persisted-settings cleanup (page + settingswindow; engine rebake; also fixes WebGL2's Lighting reset to 16).
2. Gap 2: either the corpus entries or `genNormals` off on WebGPU before the 12-10 defaults reach live WebGPU clients.
3. Gap 7 fallback, so the next unknown key degrades instead of vanishing.
4. Gaps 3 and 4 from a NIF scan + one long `?shaderlog=1` capture; drop gap 5's stale keys in the same corpus refresh.
5. Gap 6 when mod support is in scope.

Proof: the readiness audit's gate (s1010-s1013, s1613, s989, s990, s994, s1280 at 0 `wgsl miss`), plus a new scenario
that changes each Options lighting/water control and a revisit of a cell after the generator has finished (gap 2),
both asserting `missingModules=0`. Risk: none for multiplayer; corpus additions grow the WGSL download (budget note).
