# Hotfix 15 shader portability audit (D3D12/FXC, Metal/Safari) — pass 283

Notes only (OT3-1065). Scope: every shader the hotfix-15 defaults reach on WebGPU besides eyeadapt.omwfx
(being fixed separately): SSAO, god rays, adjustments (HDR filmic), bloomlinear, aerial haze in `fog.glsl`,
real-water caustics/foam/colour in `water.frag` + `lib/water/caustics.glsl`. Head `cdb44dd97`.
WGSL read from `wasm-build/webgpu/wgsl/out` (manifest 2026-12-09 23:16, newer than both technique sources).

## Key fact: naga catches none of this class

Every one of the 365 `out/*.wgsl` modules starts `diagnostic(off, derivative_uniformity);`
(`wasm-build/webgpu/wgsl-bake.mjs:220-222`). Tint (Chrome) and WebKit honour the same directive, so a
derivative in non-uniform flow is **not** a WGSL validation error anywhere, in the bake or the browser.
What is left is the backend compiler: FXC (Windows D3D12) refuses a gradient instruction (`textureSample`)
inside a loop it cannot unroll (prod OT3-1498, E_FAIL). Metal (MSL) compiles derivatives in loops and branches
without complaint (undefined only at quad divergence: a visual artefact, never a pipeline failure).
naga does not lower WGSL loops as counted `for`: every GLSL `for` becomes `loop { if (i < N) {...} else { break; } }`,
which is exactly the shape Tint hands to FXC as `while(true)` with a break.

## Hits

| # | where | what | naga/bake catches? | who fails | severity |
|---|---|---|---|---|---|
| H1 | `openmw/files/data/shaders/godrays.omwfx:156-158` (rays pass, also fsroot copy) | `omw_Texture2D(RT_GRMask, ...)` (implicit derivative) inside the 24-tap loop. WGSL `ab297ffb7addce2c.frag.wgsl:131-150`: `loop { if (_e61 < 24i) { textureSample(RT_GRMask, ...) } else { break; } }` | no | FXC only if it fails to unroll a 24-trip `while(true)`; constant trip count, so FXC probably force-unrolls (warning X3570) — **unproven** | high: god rays are on by default on high, a failure drops WebGPU for every Windows high-tier player (with OT3-1498's fallback: a WebGL2 boot, not a black screen) |
| H2 | `openmw/files/data/shaders/ssao.omwfx:158` (AO pass, 8 taps; reads via `aoViewPos -> omw_GetDepth`) | implicit depth read inside the tap loop. WGSL `d1e9378d05720b57.frag.wgsl:439-478`, same `loop/if/else break` shape | no | FXC (same as H1) | high when SSAO is default (mid+high) |
| H3 | `ssao.omwfx:190-194` and `:211-215` (two 5-tap depth-aware blurs) | `omw_GetLinearDepth(uv)` and `omw_Texture2D(RT_AO / RT_AOBlur, uv)` in loops; the data-dependent weight is a ternary (WGSL `select`, not a branch), so no divergent flow | no | FXC (same) | high, same as H2 |
| H4 | `server/test/omwfx-fxc.test.ts` | the OT3-1498 guard **fails on head**: it stops at eyeadapt (first file), and once eyeadapt is fixed it will fail next on godrays (offset 3348) and ssao (offsets 3235, 4270, 4977), both directories. So `npm test` and the peer image build are red until H1-H3 are fixed too | — | the suite | blocks the bake |

H1-H3 are the exact class the existing test defines, which is why they need no new test: the test was
written conservatively (any implicit read in any loop), and edgeaa's real failure had a data-dependent break,
which none of these has. Constant-trip loops usually unroll in FXC, but eyeadapt's 16x16 nested loop and a
24-tap loop are where FXC's unroller and instruction budget are least reliable, and nobody can prove it
without a Windows box. Make them pass the test.

**Fix (all three, same as edgeaa/bloomlinear in a349d66a8):** read with an explicit level. Colour targets:
`textureLod(<sampler>, uv, 0.0)` (the chain targets have no mipmaps; picture identical). Depth reads in a
loop: a `aoDepthLod(uv)` helper doing `textureLod(omw_SamplerDepth, uv, 0.0).r` (naga emits
`textureSampleLevel` on `texture_2d<f32>`/`texture_depth_2d` with an integer level — check the generated WGSL
validates; if the depth binding is a `texture_depth_2d`, the level must be `i32`, which naga does for a
constant `0.0`), then linearise as `omw_GetLinearDepth` does. Godrays: `textureLod(RT_GRMask_sampler-name, p, 0.0)`.
One commit with eyeadapt, one rebake (openmw.data + WGSL bake).

## Checked and clean

| shader | check | result |
|---|---|---|
| `adjustments.omwfx` (HDR filmic/grade) | branches at :112, :139 | arithmetic only; the one read (:151) is at top level |
| `bloomlinear.omwfx` | loops | already `textureLod` (a349d66a8); test passes |
| `fog.glsl` aerial haze :15-24 | branch, division | `if (aerialHaze.x <= 0.0)` is a uniform branch with no read; `/ h` divides by a uniform scale height (a 0 from C++ gives Inf/NaN fog, not a compile error — `webaerial.hpp` never sends 0 with x>0; float, so no integer trap) |
| `fog.glsl:47-52` sky blend | `sampleSkyColor` (texture2D) | inside `#if @skyBlending` (compile time), top level: fine |
| `water.frag:137-142, 157, 326-327` | normal-map and ripple reads | top level (the scanner's `else` was a `#else`), uniform |
| `water.frag:256-265` caustics | `omw_caustic` -> two `texture2D` in `if (cameraPos.z >= 0.0 && waterLook.x > 0.0)` | both operands uniforms: uniform branch. The UV depends on `realWaterDepth` (a depth read), so derivatives jump at depth edges: a mip pop on a shoreline pixel at worst, no failure anywhere |
| `water.frag:339-346` foam | branch | uniform condition, no reads inside (uses normals computed above) |
| all 11 SSAO/godrays/eyeadapt/adjustments WGSL modules | integer `/` `%`, dynamic array index | no integer division by a variable; WGSL defines `x/0 = x` for integers anyway and clamps out-of-range indices (robustness), so neither can fail compile on any backend |

Loops with dynamic bounds around samples: none in the hotfix-15 set besides the ones fixed in a349d66a8.
Non-uniform branches containing samples: none (the only branch with reads, caustics, is uniform).

## New-check idea (not added)

A branch scanner (implicit read under an `if` whose condition names a non-uniform value) found no hit in the
set above; since the directive makes it legal WGSL and FXC only warns (X4121) on gradients in branches, a test
would guard against artefacts rather than failures. Not worth a test now; the loop test (H4) is the one that
guards real failures. If added later: run it on `openmw/files/shaders/compatibility/*.frag` too (the existing
test reads only `.omwfx`; the scene shaders have no implicit read in any loop today — checked with the
test's own `implicitReadsInLoops` over `compatibility/*.frag|glsl` and `lib/*/*.glsl`; two lighting libs fail
its brace parser because of `#if`-split braces, and have no texture reads in loops by grep).

**Pass 284:** the scene shaders (compatibility/*, core/*, lib/*, both copies) were scanned by the same detector in
omwfx-fxc.test.ts: no implicit-derivative read inside a loop. Only eyeadapt, godrays and ssao need the textureLod fix.
