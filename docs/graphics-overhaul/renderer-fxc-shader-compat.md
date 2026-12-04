# WebGPU on Windows D3D12: keep every shader FXC-clean (OT3-1065, pass 42)

**Priority: P1** (FX1), **P2** (FX2, FX3), **P3** (FX4). Renderer robustness, follows OT3-1498. Notes only; measured on
the baked WGSL corpus in the main checkout (`wasm-build/webgpu/wgsl/out`, baked 2026-12-01, before the fix) with a
scratch scanner that is not in the repo.

## What happened (OT3-1498)

One Windows client's Dawn D3D12 backend compiled through **FXC** and refused edge-AA's fragment
(`a9de44123e3cb1ff`): a 10-step edge search that breaks on picture data and samples with implicit derivatives
(`textureSample`). FXC cannot unroll that loop and will not put a gradient instruction inside it (X3511/X4014), so
it returned `E_FAIL`. Edge-AA is in every default post chain (OT3-1068), so every WebGPU boot on such a browser lost
WebGPU, and the fallback waited for 148 errors. Commit `a349d66a8`: edge-AA and bloomlinear read with `textureLod(...,
0.0)` (the chain targets have no mips: same picture), an unbuildable pipeline falls back on the first error, and
`server/test/omwfx-fxc.test.ts` checks that no shipped `.omwfx` reaches an implicit read from a loop.

naga did not catch it because `wgsl-bake.mjs` prepends `diagnostic(off, derivative_uniformity)` to every fragment
module (needed for Tint's uniformity rule on shadow lookups, see the comment at `DERIVATIVE_UNIFORMITY_OFF`). That
switch hides exactly the class of problem FXC rejects.

## Corpus scan (165 fragment modules, pre-fix bake)

| pattern | modules | where |
|---|---|---|
| `textureSample` lexically inside a `loop { }` | 2 | `6054c91f3902cb9e`, `2100c3a104479851`: bloomlinear vertical and horizontal (now fixed) |
| the same, reached through a called function | 1 known | edge-AA (`eaRead` helper); the lexical scan misses it, the new test follows calls in `.omwfx` only |
| `textureSampleCompare` (FXC `SampleCmp`, gradient-based) inside a loop | 0 | the 138 modules with shadow lookups unroll both cascades; all lookups sit under `if`, not in loops |
| `textureSampleBias`/`Grad` in loops | 0 | |

So the **world shaders are clean today**; the problem was confined to post effects. Nothing stops the next world
shader change (a PCF loop for soft shadows, OT3-1145; a parallax or POM loop, OT3-1157; a blur loop for SSAO,
OT3-1133; a ray march for god rays, OT3-1115) from bringing it back, and every one of those on the realism track is
a loop that samples.

## Proposals

- **FX1 (P1): extend the guard from `.omwfx` sources to the baked WGSL.** A test over `wgsl/out/*.frag.wgsl` (or the
  bake itself) that fails when a `loop` body reaches `textureSample`, `textureSampleBias` or `textureSampleCompare`
  directly or through a called function. Rule for authors: in a loop, use `textureLod`/`textureSampleLevel`,
  `textureSampleCompareLevel` or `textureGrad` with gradients taken before the loop. Runs in the server suite; skips
  when the corpus is absent (peer image rule). No rebake.
- **FX2 (P2): compile the corpus with real FXC before a release.** Tint (or naga `--hlsl`) to HLSL, then `fxc.exe
  /T ps_5_1` under Wine in a container on the laptop, or a Windows GitHub runner. Catches the FXC errors FX1's pattern
  does not know (register limits, X4000 uninitialised paths, loops over 1024 iterations). Effort about a day; no
  rebake.
- **FX3 (P2): count FXC clients.** Chrome uses DXC on D3D12 when the driver has SM 6.x and falls back to FXC on older
  drivers and GPUs. Log the backend once (`adapterInfo.description` or the first compile error text) on the
  `[renderer]` line, so live data says how many players are on FXC. Page only.
- **FX4 (P3): review the derivative-uniformity switch.** Keep it global (Tint's rule fires on legitimate shadow code),
  but run the bake once a release without it and list the modules it would flag, as a report: they are where FXC and
  any future strict backend are most likely to fail.

## Cost, risk, rebake

FX1, FX2, FX4: tooling only, no engine change. FX3: page only (engine image rebuild). Risk: none to the picture.
For the browser, every FXC-only failure removes WebGPU from a whole class of Windows machines at once, so FX1 is
high value for little work. No MP effect, no assets, no licensing concern (FXC is the Windows SDK's compiler, used
only as a build check, not shipped).
