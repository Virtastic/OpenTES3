# PBR-lite + generated normal/gloss maps by default on mid/high: what is left (pass 312)

Top-5 item 4 (INDEX pass 310), DECISIONS-PENDING rows 33/34, OT3-1199/1181/1208 (PBR-lite), OT3-1157 (generated maps).
Notes only. Head `7a1561855`.

## 1. Where it stands now

- **The page defaults are already on** since `d683b2b17` (hotfix 15 look defaults, maintainer 2026-12-10):
  `PBR_TIER_DEFAULTS = true`, `TIER.genNormals` mid 1 / high 2, `TIER.pbr` mid subset / high all, low none,
  iGPU none (`omwTierGpuCap`: `pbr0,gen0`), `[fx] off pbr|gennormals`, `?pbr=`, `?gennormals=`, `?genmaps=`.
  So "flip the default" is done; item 4 is really "make it safe on WebGPU and prove the look".
- **PBR-lite needs no new WebGPU keys.** `pbrLite` is a global define: `GLOBAL_DEFINE_SETS` expands every object key
  as sh{1,2} x pbr{0,1} x dither{1,0} (`webgpu-permutation-scan.md`), and `pbrlite.test.ts` checks the corpus expands it.
- **Generated maps on WebGPU are NOT safe yet.** `d683b2b17` added only the follow-a-scrolling-diffuse keys
  (`OBJECT_FOLLOW_MATERIALS`: `diffuse+generated normal`, `+gloss`, with `textureMatrixUniforms 0`, `normalFollows`).
  The **stationary** case, which is nearly every wall, rock and floor, is still missing: `webgpu-coverage-gaps.md`
  finding 2 is open (pass 310 confirms). Result on WebGPU: the first visit draws diffuse-only (map not Ready), and the
  next rebuild of that cell (revisit, reload) draws nothing for every object whose map finished: "meshes vanish".
  WebGPU is the default renderer since 2026-12-09 (config `[renderer]`), so this hits most mid/high discrete-GPU players
  once hotfix 15 is live.

## 2. Exact WebGPU keys still needed (beyond the permutation batch in flight)

All objects.vert/frag, `reconstructNormalZ 1`, `normalMapFollowsDiffuse 0`, no `textureMatrixUniforms`; the auto unit
is `texAttributes.size()` (shadervisitor.cpp ~441-490, createProgram writes `normalMapUV=<unit>` ~691):

| # | material key (maps -> unit) | level | source |
|---|---|---|---|
| G1 | `diffuseMap 0 + normalMap 1` | 1 (mid, high) | common case |
| G2 | `diffuseMap 0 + normalMap 1 + specularMap 2` | 2 (high) | generated gloss |
| G3 | alpha-tested 516 (GREATER) + `normalMap 1` (+ G3s `specularMap 2`) | 1 / 2 | grates, fences, leaves |
| G4 | alpha-tested 518 (GEQUAL) + `normalMap 1` (+ G4s `specularMap 2`) | 1 / 2 | same, other func |
| G5 | `diffuse 0 + darkMap 1 + normalMap 2` (+ `specularMap 3`) | 1 / 2 | auto unit after NIF slots |
| G6 | `diffuse 0 + detailMap 1 + normalMap 2` (+ spec 3) | 1 / 2 | |
| G7 | `diffuse 0 + emissiveMap/glow 1 + normalMap 2` (+ spec 3) | 1 / 2 | Tribunal glow signs |
| G8 | `diffuse 0 + envMap 1 + normalMap 2` (+ spec 3) | 1 / 2 | shiny armour pieces on stands |
| G9 | character preview FORCE_OPAQUE 1 for G1, G2, G3, G4 | 1 / 2 | finding 4 (inventory doll) |

PBR on/off and shadow-map count expand for free. That is 16 materials (+4 preview), about 32 vertex+fragment pairs per
global set, x8 global sets; the pass-306 size estimate (+3 materials ~0.95 MB br total) grows to roughly +0.2-0.3 MB br
for the full list. The mechanical form (for every OBJECT_MATERIALS entry with a diffuse and no normal map, emit
"+ auto normal on unit N" and "+ auto gloss on N+1") is the better change and stays inside `permutations.mjs`
(an engine-side corpus rebake through glslang+naga, no C++).

Also the UV-animated stationary siblings are NOT needed: an animated diffuse is exactly the follow case already in.

## 3. Interim guard (ready-to-apply page diff)

`~/opentes3-work/gfx-diffs-combined/pbr312-wgpu-gennormals-guard.diff` (not committed): in `__genNormals`, after the
explicit `?gennormals=` / `?genmaps=` / `[fx]` checks, a WebGPU boot (`window.__omwRenderer.chosen === 'webgpu'`)
returns 0; `?wggen=1` lifts only this guard. WebGL2 keeps the tier level; PBR-lite stays on for both. Plus a
`normalgen.test.ts` case (pageShaders gains a renderer arg). Checks done in a scratch copy: `git apply --check` ok,
`node --check` on every inline script ok, `normalgen.test.ts` + `gpu-class.test.ts` via `ci/capped.sh`: all page
tests pass (engine-file tests skip, as in the server image).
- Assumption to verify on apply: the renderer decision (`window.__omwRenderer`) is made before the settings block
  writes `settings.cfg`. If the order is ever reversed the guard is a no-op (fails open to today's behaviour), so the
  risk is only "guard does nothing", never a crash.
- Remove the guard in the same commit that bakes G1-G9.
- Priority: **P1 before hotfix 15 reaches live WebGPU clients**, unless G1-G9 ride in that bake.

## 4. Frame-time cost per tier (existing figures)

| tier | PBR-lite | generated maps | source |
|---|---|---|---|
| low | off | off | TIER |
| mid (dGPU) | est. +1.0 ms (cheap subset) | ~0 ms/frame (generated in idle frames, genFrameMs 20); +48 MB GPU (genBudget) | DECISIONS-PENDING 33/34, next-fidelity-wins 1/2 |
| high (dGPU) | est. +2.0 ms (adds ambient specular) | ~0 ms/frame (genFrameMs 18); +96 MB GPU | same |
| iGPU any tier | off (cap) | off (cap) | omwTierGpuCap |

No on-device measurement exists for either yet: both figures are estimates. The first real numbers come from s990's
per-tier off/on record (pbrlite test references it) and the `fx=` telemetry split (pbr, gennormals) once hotfix 15 is
live: compare frameMs p50/p95 for `fx` with and without `pbr` per tier and adapter class for a week. On WebGPU, one
extra cost: the genmaps first-visit -> rebuild switch is also a pipeline switch (new key per object), so a G1-G9 bake
should go with prewarm coverage (OT3-1789/1792 prewarm lists) or the first rebuild stutters.

## 5. Visual proof set (s1280 draw-up)

Run baseline vs `DRAWUP_QUERY` = `pbr=0&gennormals=0`, `pbr=1&gennormals=0`, `pbr=1&gennormals=2`, on both renderers
(WebGPU with `wggen=1` once G1-G9 are baked), tier high and mid, Arc GPU, 1 lane:
- Seyda Neen exterior, noon clear (stone, wood, plaster relief under sun; gloss level 2 on high).
- Census office interior (lamp-lit walls, floor; the "vanish" check: leave and re-enter the cell after the maps are Ready,
  then compare the second visit on WebGPU against WebGL2 - must match).
- Balmora at rain (wetness on paving: PBR wet surfaces).
- Vivec canton interior (large flat walls, banding/shimmer under specular AA).
- A glass/crystal view (Mournhold or Arena glass: PBR glass light-through).
- Close-up NPC + inventory doll (heads/bodies must stay unmapped per NormalGen::classify; doll parts visible = G9).
Pass: no missing meshes on the revisit pose, no new `missModules` in telemetry, relief visible on high vs off, no
heads mapped. These same poses feed s1711-s1716 (top-5 item 3).

## 6. Risks

- Browser: memory +48/+96 MB on 8 GB machines (budgeted, iGPU excluded). Multiplayer: none (client-only look).
- Look: every surface changes; already approved by the maintainer (2026-12-10).
- No new assets, no licence concern. G1-G9 need a WebGPU corpus rebake (engine image); the guard is page only.
