# Shadows: what each tier gets, what still looks wrong, and the cheapest wins (OT3-1065, pass 259)

> **Rebuild (pass 328): easier, step 2.** The maps are drawn from the new lists, without a walk per map. SH3 (bias) has to be judged again there; finer shapes hang on it.

**Priority: P1** (SH1 the iGPU cap, SH2 a 4-tap PCF on mid/high), **P2** (SH3 slope-scaled bias review, SH4 actor-only
on low, SH5 indoor policy), **P3** (SH6 player contact shadow). Notes only, from a code read of hotfix 13
(engine `541aa95e601e`, which carries OT3-1415's world-anchored fit and OT3-1670's cached disabled-shadow dummy). No run.

> Pass 261: items renamed SW1-SW6 -> SH1-SH6 (SW* now belongs to the sky note; lightning is LT1). File names unchanged.

## What runs now (code read)

Settings come from `play/index.html` (the `[Shadows]` block, ~line 3746; the tier table, ~line 3540). Everything else
is `openmw/files/settings-default.cfg` `[Shadows]`, which the page does not override.

| | low | mid | high |
|---|---|---|---|
| map size | 2048 | 2048 | 4096 |
| cascades | 1 | 2 (split at 768) | 2 (split at 1024) |
| distance (units / m) | 512 / 7.3 m | 3072 / 44 m | 4096 / 58 m |
| fade start | 0.6 (4.4 to 7.3 m) | 0.45 (20 to 44 m) | 0.45 (26 to 58 m) |
| memory (depth) | 16 MiB | 32 MiB | 128 MiB |
| texel near the player (est.) | ~0.5 unit | ~0.75 to 1 unit | ~0.5 unit |
| actors, player, terrain | yes | yes | yes |
| objects (statics, buildings, trees) | **no** (`objShadow: false`) | yes (OT3-985) | yes |
| interiors | actors and player only, from the fixed "interior sun" (`perf-indoor-shadows.md`) | same | same |

Texel figures are estimates: the base ortho's half-width is the power-of-two ceiling of the frustum's bounding sphere
(`webshadowfit.hpp`), and cascade 0's crop is a latched power of two (`mwshadowtechnique.cpp` ~2875). The real values
are in `window.__omwShadowStats` (`texel`, `texel0`, OT3-1105); read them from the next s993/s1280 run before quoting.

**Correction (2026-12-23, worked out from the fit code, not measured):** near the player it is about **1 unit on every tier** in a
16:9 window at 60 degrees, not 0.5. The near slice needs a half-width of 599 (low), 898 (mid) and 1197 (high) units, and
rounding up to a power of two takes 1024, 1024 and 2048. In a 21:9 window mid gets 2 units; upright on a phone it is 0.5.
On **low** a square of 512 units round the eye would hold all that is ever shadowed: 0.5 unit instead of 1, with fewer casters
and no larger map. On mid and high it is a trade, because the crisp map now reaches well past the split. On a face the
difference cannot be seen ([`people-up-close.md`](people-up-close.md), section 5); on the ground nobody has looked. After Christmas, with the engine rebuild.

**High with built-in graphics is worse off (pass 359):** maps of 2,048 with high's reach give 2 units near and 8 far, twice as coarse as mid and high (OT3-3353, [`what-most-laptops-get.md`](what-most-laptops-get.md)).

**January, off, `?snugshadow=1` (OT3-3353):** the maps fit their part of the view in small steps, not in powers of two: 1.25 and 5 units there with the reach kept at 4,096. Finer near by and far off on every tier; **coarser** from about 20 m ahead and 13 m to the side to 28 to 34 m, where the far map now takes over from the near one (high and built-in graphics). It also draws the casters that the near map lacked (finding 2172). Worked out, not seen, not timed: s2005 step `laptopsnug`.

Pipeline facts that matter for the proposals:

- **Stabilisation is already done** (for a sun at rest; for the moving sun see finding 2162, `docs/sp-with-friends/2162-*.md`,
  which carries the grid with the eye). OT3-1415 snaps the base ortho on the world coordinate along a fixed light basis,
  sized by the bounding sphere so yaw does not change it; each cascade crop is a latched power-of-two square snapped to
  whole texels. The fixed web cascade split (`webCascadeSplit`, OT3-1048) and the `CASCADE_BLEND = 0.1` band in
  `shadows_fragment.glsl` remove the split-line pop. "Texel snapping to stop shimmer" is therefore not a new win; what
  is left of shimmer is the sub-texel aliasing of one hardware tap (below), not crawl.
- **Filtering is one hardware tap.** GL: `sampler2DShadow` with LINEAR min/mag (`mwshadowtechnique.cpp:591`) and one
  `shadow2DProj` per cascade, which the driver turns into a 2x2 bilinear PCF. WebGPU: `textureSampleCompareLevel` with a
  linear comparison sampler (`wg_shadows.cpp:124`), the same 2x2. Edges are hard, a 1-texel ramp: at 0.5 unit/texel
  that reads as a stair-stepped line on ground, and a ~2 unit/texel stair in the far cascade.
- **Bias is the engine default**: polygon offset factor 1.1, units 4.0 on the caster pass, plus `normal offset distance
  = 1.0` in the receiver. There is no slope term beyond what the polygon-offset factor gives in the caster.
- **Formats**: GL asks for `GL_DEPTH_COMPONENT24` (WebGL2 core; compare is force-enabled in the glue,
  `WASM_ADAPTATIONS.md`); WebGPU uses one `depth32float` 2D array per view. Both are safe on every browser we accept.
- **Interiors** keep the pass (only OT3-1187's sunless skip is outdoors), casting actors/player only, from the cell's
  fixed AMBI direction, not from the lamps.

## Visible problems, ranked by how often a player sees them

1. **Hard, stair-stepped edges** on every shadow, worst at the far cascade on mid/high (2 unit texels) and on the
   player's own shadow on flat ground. Cause: one 2x2 PCF tap. Not a bias problem.
2. **Low has no building or tree shadows** and ends at 7 m: towns look flat and actors' shadows pop in close.
   Intentional for cost; see SH4 for a cheaper shape.
3. **Acne on gently curved terrain at grazing sun** (dawn/dusk): the constant `units 4` is tuned for desktop 24-bit
   depth at OpenMW's default ranges; with a 4096 map over 1024 units the depth slope per texel differs from upstream's
   3 x 1024 cascades over 8192. Unmeasured; look for it in the s1280 dawn frames before changing anything.
4. **Peter-panning** of feet on thin casters (planks, fences): the normal offset of 1 unit plus offset units 4 lift the
   contact point. Mostly hidden at these texel sizes; visible on the player at low sun.
5. **Interior shadows from the wrong direction** (fixed AMBI vector, not the torch the player stands next to). Already
   written up in `perf-indoor-shadows.md`; this note does not repeat it.
6. **Integrated GPUs on high**: 128 MiB of 4096 maps and both cascades in one submit (the OT3-1499 TDR). Covered by
   `perf-integrated-gpu-shadow-cap.md` IG1; still not applied.

## Cheapest wins

| id | change | where | cost per tier | risk | pri |
|---|---|---|---|---|---|
| **SH1** | Apply IG1: an integrated GPU never gets the 4096 map (2048, mid's two cascades). | `play/index.html` tier block, page only | saves 96 MiB and ~4x caster fill on iGPU high | none; no rebake | **P1** |
| **SH2** | 4-tap rotated-grid PCF (4 compare taps at +-0.5 texel, each itself 2x2 bilinear = an effective 3x3 soft edge) on **cascade 0 only** for mid/high; low and the far cascade keep 1 tap. A `#define` from a tier setting. | `shadows_fragment.glsl`, and the WGSL helper in `wg_shadows.cpp` (`omw_shadow_*`) for parity | ~3 extra compare taps per shadowed pixel inside 14.6 m (high) / 11 m (mid): est. 0.2-0.4 ms at 1080p on a mid dGPU, more on iGPU (hence not on low) | engine rebake; WebGPU must match or the renderer-pair parity check flags it; the tap loop must stay uniform-control-flow safe (Level variant already is) | **P1** |
| **SH3** | Bias by tier: keep `factor 1.1`, drop `units` to 2.0 on high (4096: half the texel), keep 4.0 on low/mid; review normal offset 1.0 against `texel0`. | page writes `polygon offset units` / `normal offset distance` | free | acne returns if wrong: only after an s1280 dawn A/B | P2 |
| **SH4** | Low: actor-and-player casters but a **longer reach** (512 -> 1024) on the same 2048 map, texel ~1 unit, instead of turning objects on. | page tier table | **not free (pass 321):** 1024 covers four times the area at 22-25 draws an NPC; use 768 and pay for it ([`low-tier-looks.md`](low-tier-looks.md)) | blurrier player shadow on low | P2 |
| **SH5** | Indoors on low: `enable indoor shadows = false` (pass 212's recommendation): the wrong-direction shadow is the visible defect and the pass costs a full caster traversal. | page, one key | saves one shadow pass indoors | the player loses their shadow in interiors on low | P2 |
| **SH6** | A player contact shadow: a small projected dark blob under the feet (a decal quad, faded by height) only where the shadow map ends (beyond 7 m on low, never needed on mid/high near the player). | engine (new node) | one quad | new mesh + rebake; looks un-Morrowind if visible next to a real shadow | P3 |

Not recommended: a third cascade (the WebGPU corpus holds only 1-2 cascade variants; 3 draws shadowed surfaces nowhere
on WebGPU, per the page comment), VSM/ESM (needs a float colour target, blur passes, light bleeding on Morrowind's
stacked geometry), and a 8192 map anywhere (the old single-cascade setup; 256 MiB).

## Browser and multiplayer risk

- WebGL2: `DEPTH_COMPONENT24` + compare mode are core; PCF taps are ordinary `texture` compares, no extension. Safe.
- WebGPU: `depth32float` with a comparison sampler is core; extra `textureSampleCompareLevel` calls are fine in
  non-uniform flow. The parity bar (visual parity with GL2) means SH2 must land in both shaders in one change.
- iGPU cap (rank 2 / IG1) must come **before** SH2 on any tier an iGPU can reach, or SH2 adds cost to exactly the
  machines that hung.
- Multiplayer: none. Shadows are local rendering; no state crosses the wire.

## Top recommendation

Apply **SH1 (IG1)** now (page-only, no rebake, fixes a known crash class), then **SH2** (4-tap PCF on cascade 0, mid
and high, GL and WGSL together) as one engine change proven by s993 (swim readings unchanged) and s1280 (edge softness
in the near band), with the renderer-pair parity check.

## Pass 260: SH2 drafted (not applied)

Draft `~/opentes3-work/gfx-diffs-combined/sw2-pcf-cascade0.diff` (sha256 `6a613e9e932f`, +55/-3, 6 files):

- `[Shadows] pcf taps` (1 or 4, default 1; `shadows.hpp`, `settings-default.cfg`). `ShadowManager::getShadowDefines`
  adds `shadowPcfTaps` and `shadowMapTexel` (1 / map resolution, a constant so GLSL 1.20, the ES 3.00 rewrite and the
  WGSL bake all see a literal; no `textureSize`). The disabled defines set 1 / 0.0.
- `shadows_fragment.glsl`: inside the cascade loop, `#if @shadowPcfTaps == 4 && @shadow_texture_unit_index == 0`
  replaces the one `shadow2DProj` with four `shadow2D` compares at +-0.5 texel, averaged. Far cascades and low keep
  one tap. `shadow2D` is already shimmed for ES (`shadermanager.cpp` `omw_shadow2D`) and the WGSL prep specialises
  sampler functions, so **WebGPU gets the same taps from the same GLSL through the bake**: parity holds, provided the
  WebGPU corpus is regenerated with the `shadowPcfTaps=4` permutations (otherwise those surfaces draw nowhere on
  WebGPU, as a 3-cascade count does). `wg_shadows.cpp` gains `omw_shadow_layer_pcf4` so the registry helper matches.
- Page: `TIER.shadowPcf` (low 1, mid 4, high 4); `?shadowpcf=0|1` off, `?shadowpcf=4` forced on.

Checks: `git apply --check` clean on `486c51241`; in a scratch copy, syn-hooks ok with and without `OMW_TEST_HOOKS` on
`shadow.cpp`, `shadows.hpp`, `wg_shadows.cpp`; every inline page script passes `node --check`. The GLSL was not
compiled (no glslang run here): the bake's WGSL step is the first compile. Ordering: **after rank 2 / IG1** (SH1).
Proof: s993 (no swimming vs `&shadowpcf=0`, same bake) and s1280 (near-edge softness, GL2 vs WebGPU stills),
1 lane. DECISIONS-PENDING row 25. Unrun, no bake.

## Pass 279: SH2 r3, uniforms instead of defines

Pass 278 (`webgpu-permutation-budget.md`) found that r2's defines would add ~590 WGSL sources per texel value and,
because `permutations.mjs` never expanded them, make every shadowed WebGPU shader miss. The r3 draft,
`~/opentes3-work/gfx-diffs-combined/sw2-pcf-cascade0-r3.diff` (`77f4be930cfa`, on top of rank2-all, +63/-3, 7 files), removes both defines:

- `shadow.cpp` `setupShadowSettings` puts `shadowPcfTaps` (4 or 1) and `shadowMapTexel` (1 / map resolution, so the
  iGPU cap and `?shadowres=` are followed with no new variant) on the shadowed scene's state set;
  `disableShadowsForStateSet` sets taps 1 for the fake map.
- Both are appended to `wgsl-prep.mjs` `FRAME_BLOCK` (the shared per-frame block, group 0 binding 4). The bridge fills
  frame members by uniform name from the scene state, so WGSL reads the same values as WebGL2; the block grows from 500
  to 508 bytes and stays one 512-byte block. Unset reads 0, which the shader treats as one tap.
- `shadows_fragment.glsl`: `if (shadowPcfTaps > 3.5)` (uniform control flow) inside the existing
  `#if @shadow_texture_unit_index == 0`, else the old `shadow2DProj`.

Checks (scratch copies): `git apply --check` clean on rank2-all; syn-hooks ok with and without hooks on `shadow.cpp`,
`shadows.hpp`, `wg_shadows.cpp`; `node --check` on `wgsl-prep.mjs`; `permutations.mjs` `expandAll()` on rank2 and on r3
gives the same corpus key list byte for byte (195 keys, 533 sources), and the r3 expansion carries `shadowPcfTaps`.
**Adds 0 WebGPU permutations.** rank2-all needs its own refresh (one page hunk fails on e9037927d after OT3-1734).
