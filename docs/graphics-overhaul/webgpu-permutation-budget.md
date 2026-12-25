# WebGPU permutation budget (pass 278, OT3-1065, notes only)

> **Rebuild (pass 328): obsolete for objects, step 2.** With one lit shader a new look is a value, not a second copy of every module. New defines for objects should wait for it.
>
> **Pass 310:** the sync-pipeline stall this note budgets is mitigated by OT3-1789/1792 (async creation + prewarm) in hotfix 15.

Each new `[Shaders]` define that the page can flip per tier or per URL makes a second copy of every
WGSL module whose template reads it. Pass 277's actor skin define did this again. This note
measures the set from the files, projects it for each pending row, and says which rows should use a
uniform instead of a define before they ship.

## How the WGSL is made and shipped (today)

- `wasm-build/webgpu/permutations.mjs` expands the realistic material set under every entry of
  `GLOBAL_DEFINE_SETS` (today: shadow maps {1,2} x `pbrLite` {0,1} = 4 sets). It writes
  `wgsl/corpus.host.json`. `wgsl-bake.mjs` then runs glslang, naga and the prep step **serially**, one
  source at a time, and writes `wgsl/out/<hash>.<stage>.wgsl` + `.reflect`, plus a `.clip` variant
  of each paired vertex shader.
- A global define changes a source's hash only when its template reads the `@define`. ShaderManager
  substitutes `@name` textually, so a define multiplies only the templates that use it:
  - `@pbrLite`: objects.frag/vert, terrain.frag/vert, terrain_layers.frag, plus the lighting lib.
  - `@sceneDither`: terrain, groundcover, objects, bs/default, water and sky frag.
  - `@shadow_texture_unit_list`: everything that includes shadows_fragment/vertex.
  - Skin (`@actorSkin`, pass 277 diff): objects.frag only.
- `link-openmw.sh:255` preloads `wgsl/out` and `templates/` into `openmw.data` at
  `/resources/shaders/wgsl`. That is an emscripten `--preload-file`, so **every player downloads
  every module at boot**, whatever their tier and renderer (the `.br` sibling is what goes over the
  wire). WebGL2 players pay for it too.
- At runtime, modules (`wgpu_scene.cpp:1399`) and pipelines (`:2600`) are already created **lazily**
  on first draw, with the sync `wgpuDeviceCreateShaderModule` / `wgpuDeviceCreateRenderPipeline`
  (timed as `pipelineMs`). A global define has one value per session, so it **does not add
  pipelines a player compiles**. It adds bytes to the download and minutes to the bake. Per-material
  variants are the only thing that add runtime pipelines.

## Measured (files on disk, 2026-12-09)

| corpus | sources (frag/vert) | WGSL files (+clip) | WGSL raw | WGSL brotli | .reflect brotli | bake (serial) |
|---|---|---|---|---|---|---|
| **OpenTES3 head** (sh{1,2} x pbr{0,1}), `wasm-build/webgpu/wgsl` 23:13-23:16 | 533 (365/168), 195 keys, 433 programs | 683 (533+150) | 15.98 MB | **2.92 MB** | 0.35 MB | **~157 s** (0.295 s/source) |
| **hotfix-15 defaults** (+ `sceneDither` {1,0}; uncommitted edit in the `look3-12092344` worktree, needed because HDR on mid/high defines sceneDither 0) | 826 (658/168) | 976 | 26.75 MB | ~4.9 MB (gzip 4.68 MB measured; br at head's 0.183 ratio) | ~0.4 MB | **~247 s** (0.30 s/source) |

Bake times come from file mtimes (corpus written, then `manifest.json` written), with naga 30.0.1.
`logs/bake-wgsl.log` has the head line: `533/533 (+150 clip) 15980891 bytes of WGSL (2916785 brotli)`.

The heavy part is objects.frag: 192 sources, 7.30 MB of the 15.98 MB (38 KB of WGSL each), then
terrain.frag (68, 2.61 MB) and objects.vert (132, 1.51 MB). On head, 324 of the 365 fragment
sources include shadows_fragment.

**Gap on head:** OpenTES3's `permutations.mjs` has no `SCENE_DITHER_VALUES`. A WebGPU boot with HDR
on (the hotfix-15 default on mid/high with a discrete GPU) defines `sceneDither 0`, and no module in
the head's bake has that hash. The `look3` edit fixes this, but it is not committed yet. Land it
before the next WebGPU bake.

## Projection per pending row (as written today, i.e. as defines)

The base is the hotfix-15 corpus (826 sources, ~4.9 MB br, ~247 s). Each row is added on its own.

| row | how the diff does it | extra sources | +WGSL br (download) | +bake | runtime pipelines |
|---|---|---|---|---|---|
| 38 skin (OT3-1736) | `@actorSkin` global define, `ACTOR_SKIN_VALUES` x2 | objects.frag x2: **+~290** (192 frags at head x the dither split) | **+~2.0 MB** | +~85 s | 0 (one value per session) |
| 25 SH2 PCF | `@shadowPcfTaps` {1,4} **and** `@shadowMapTexel` (a float that depends on the shadow resolution: 2048 on mid, 4096 on high, others via the iGPU cap or `?shadowres`) | shadowed frags (~590 of 658) for the sh2 set x3 (pcf1, pcf4@2048, pcf4@4096): **+~590**, plus another ~295 for each extra resolution value | **+~3.5 MB** | +~175 s | 0 |
| 33 PBR-lite | already in the corpus (`PBR_LITE_VALUES`) | 0 more (it already costs ~+40%) | 0 | 0 | 0 |
| 34 generated maps | material variants (`diffuse+normal(rg)`, `+specular`, alpha-tested rg) already in `OBJECT_MATERIALS` | 0 | 0 | 0 | **+ a few programs per cell** (each rg/gloss material is a new pipeline on first sight) |
| 35 bloom | omwfx passes (globals-independent) | +2-4 | <0.05 MB | ~1 s | +2-4 post pipelines |
| 36 vd 24576 / 37 water sky-only | settings and RTT changes, no new define | 0 | 0 | 0 | 0 |

**All rows shipped as written:** objects.frag goes from 48 materials x 2 sh x 2 pbr (192) to
48 x (1 + 3 PCF/texel) x 2 pbr x 2 dither x 2 skin = **1536**. The corpus becomes about **2,200
sources, ~75 MB raw, ~13-14 MB brotli in every player's `openmw.data`** (head: 2.9 MB), and the
serial bake takes **~11 min**. The download grows 4.5x for features that cost one uniform branch each.

**Correctness, not just size:** `sw2-pcf-cascade0-r2.diff` does not touch `permutations.mjs`.
`shadowPcfTaps`/`shadowMapTexel` are shadow defines (`ShadowManager::getShadowDefines`), so they
change the hash of every shadowed source. As written, SH2 would make **every shadowed scene shader a
`[gpu] wgsl miss` on WebGPU**, which means terrain, objects and water draw nothing. Do not ship
row 25 without one of these: the `permutations.mjs` expansion, or (better) the uniform switch below.

## First-load pipeline cost on WebGPU

- Global defines do not raise the count. Warm-up still creates 13-70 pipelines (usually 51; up to
  45 in one frame, `webgpu-pipeline-prewarm-plan.md`), each through the sync API. On D3D/FXC iGPUs
  that is 50-500 ms per pipeline, so it is the real hitch, and it is independent of the corpus size.
- A uniform branch makes each shader slightly larger: skin wrap+rim is about 25 GLSL lines in a
  66 KB objects.frag (~+1-2%), and PCF 4 taps about 20 lines. Per-pipeline compile time grows about
  that much. That is noise next to 50-500 ms, and far cheaper than 2 MB more per boot.
- Row 34 is the one that adds pipelines: generated rg normals plus gloss give new material keys.
  Expect a few new pipelines per new cell on mid/high, compiled on first sight. Read `pipelinesNew=`
  in the s1602/s989 proof runs for row 34.

## How to keep it bounded

1. **A uniform branch for cheap, per-tier features (the rule from now on).** A feature that is a
   few ALU ops behind an on/off switch gets a uniform, not a define. The switch is uniform control
   flow, so the GPU skips it for free and derivatives are unaffected. Put the uniform in the frame
   block (`wgsl-prep.mjs FRAME_BLOCK`, binding 4, 512 bytes, one layout for every program). Then it
   costs no binding and no new hash, and WebGL2 reads the same uniform name.
2. **No resolution-derived values in defines.** `shadowMapTexel` must be a uniform (frame block) or
   `textureSize` / `textureDimensions`. Any value that a URL, the iGPU cap or a tier can change is a
   hash that the bake may never have seen.
3. **WGSL `override` constants (specialization), only for heavy switches.** naga's SPIR-V frontend
   maps `OpSpecConstant` to `override`, and `GPUProgrammableStage.constants` sets it at pipeline
   creation. That gives one module for both values and a dead-code-eliminated pipeline. The cost:
   GLSL ES 3.00 (WebGL2) has no `constant_id`, so the template must still `#if` on the WebGL2 side,
   and the bake must emit `layout(constant_id=N)` only on the WebGPU path (in `wgsl-prep`). It is
   worth doing only for a switch that removes much code, such as PBR-lite. It is a spike, not for
   the next row.
4. **Lazy creation is already in place.** The next step is `wgpuDeviceCreateRenderPipelineAsync`
   plus the prewarm list (`webgpu-pipeline-prewarm-plan.md`). That moves the 50-500 ms compiles off
   the frame. It does not depend on this note.
5. **Stop shipping every module to every player** (later): fetch `/resources/shaders/wgsl` on
   demand (a Range read or a separate `wgsl.pack`), only when the renderer is WebGPU. WebGL2
   players then download 0 bytes of WGSL. This is a bigger change. Steps 1-2 come first.
6. **Parallelize `wgsl-bake.mjs`.** It is serial at 0.3 s per source. A worker pool of 16 cuts
   247 s to about 20 s, and the bake stays the same whatever the corpus grows to. Tooling only,
   with no effect on players.
7. **A budget check in the bake** (proposed test): fail `server/test/webgpu-wgsl.test.ts` or the
   bake when the corpus is more than 1.25x its recorded size, or WGSL brotli exceeds 6 MB, unless
   the budget line is raised in the same commit. That way a new define is a deliberate decision.

## Pass 279: rows 38 and 25 redrafted

Both switches are drafted. Skin is `skin1-wrap-rim-r2.diff` (a1a289207500), and SH2 PCF is `sw2-pcf-cascade0-r3.diff`
(77f4be930cfa, which adds two FRAME_BLOCK members). In each case the expanded corpus key list is byte-identical before
and after (195 keys, 533 sources), so they **add 0 WebGPU permutations**.

## Which pending rows switch before they ship

| row | verdict | change |
|---|---|---|
| **38 skin** | **switch to a uniform** | Drop `@actorSkin` and `ACTOR_SKIN_VALUES`. The `skinAmount` uniform already exists (0 = off): branch on `skinAmount > 0.0` under `PER_PIXEL_LIGHTING`, and gate the tier with the setting writing 0 for every node instead of a define. Saves ~290 sources / ~2 MB br / ~85 s. |
| **25 SH2 PCF** | **switch to a uniform (required)** | `shadowPcfTaps` becomes a frame-block uniform (int, branch), and `shadowMapTexel` a frame-block uniform (or `textureSize`). This fixes the WebGPU miss and saves ~590+ sources / ~3.5 MB. |
| dither (OT3-1110, uncommitted) | land the expansion now, switch to a uniform next | It is needed today for correctness. Later make `sceneDither` a frame-block uniform (the page already treats `?dither=` as an A/B switch). Saves ~290 sources / ~1.8 MB. |
| 33 PBR-lite | keep the define for now | Already baked; it is a large code switch. Candidate for an `override` spike (item 3) after the next releases. A uniform would make every non-PBR player compile the GGX path. |
| 34 gen maps | no change | Its cost is runtime pipelines, not corpus. Watch `pipelinesNew=`. |
| 35 bloom, 36 vd, 37 water | no change | No new scene define. |

With skin and PCF as uniforms (and dither later), the hotfix-15+rows corpus stays at about
**826 sources / ~4.9 MB br** (533 / 2.9 MB once dither is a uniform too). Without that, it is
~2,200 / ~13-14 MB.

## Cost, risk, proof

- Effort: skin as a uniform is about 10 lines in the pass 277 diff. PCF as a uniform is about 20
  lines plus a frame-block field (wgsl-prep `checkBlocks` covers it). The budget test is about 30
  lines. Parallelizing the bake is about 40 lines.
- Frame time: uniform branches cost ~0 when off and the same as the define when on.
- Risk: a frame-block field that WebGL2 does not set reads 0, so the default must be "off = 0".
- Rebake: both switches change GLSL, so they need an engine rebake and a WGSL bake.
- Proof: a WebGPU boot on mid/high with `?skin=1&shadowpcf=4` and HDR on shows no `[gpu] wgsl miss`
  (s1602 / s989, 1 lane), plus the corpus size line in `bake-wgsl.log`.
- Licensing: none. Priority: **P1 for row 25** (correctness), **P2 for row 38 and the budget test**,
  P3 for the rest.
