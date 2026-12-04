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

## Implementation spec (pass 53, OT3-1500): FX1 (+ FX3)

Code read at `9df2b86a9`. The WGSL corpus is produced locally by `wasm-build/webgpu/wgsl-bake.mjs` (`bake(corpus,
tools, outDir)` :380; `translate` :231 prepends `DERIVATIVE_UNIFORMITY_OFF` :222 through
`withDerivativeUniformityOff` :223) into `wasm-build/webgpu/wgsl/out/` (gitignored, not built by the Dockerfile;
`link-openmw.sh` ~255 preloads it). The existing GLSL-side guard is `server/test/omwfx-fxc.test.ts`
(`implicitReadsInLoops`, call-following inside one technique).

**The change.**
1. `wgsl-bake.mjs`: export `fxcLoopSamples(wgsl)` returning the list of `fn` names / loop sites where a `loop`,
   `for` or `while` body reaches `textureSample(`, `textureSampleBias(` or `textureSampleCompare(` directly or
   through a called `fn` in the same module (build the call graph with a regex over `fn name(...) {` blocks and
   the brace matcher; WGSL modules are self-contained). Allowed in loops: `textureSampleLevel`,
   `textureSampleCompareLevel`, `textureSampleGrad`, `textureLoad`.
2. In `bake()`, after a fragment module translates, run it; a hit pushes `{hash, stage, step: 'fxc loop sample',
   error}` to `failed` exactly like `checkPrograms` failures, so the bake reports it and `main()` exits non-zero.
   Env `OMW_WGSL_FXC_CHECK=warn` downgrades to a printed warning (the rollback if a false positive blocks a bake).
3. `server/test/webgpu-wgsl.test.ts`: unit cases for `fxcLoopSamples` (direct hit, through a helper, a
   `textureSampleLevel` loop that passes, the two bloomlinear and the edge-AA shapes from OT3-1498), plus a corpus
   case over `wasm-build/webgpu/wgsl/out/*.frag.wgsl` that `skip`s when the directory is absent (peer image rule).
4. FX3 (page only, cheap, same ticket): on the first `uncapturederror`/pipeline error whose text contains `FXC`
   or `X3511`/`X4014`, append `fxc=1` to the `[renderer]` line and the telemetry (`omwRendererTelemetry`,
   `play/index.html` ~1915), so live data counts FXC clients.

**Parity check.** No shader output changes: the bake's `manifest.json` hashes are identical before and after
(the check only reads). The pre-fix corpus (165 fragment modules, 2026-12-01) must flag exactly the 3 modules the
pass 42 scan found (`6054c91f3902cb9e`, `2100c3a104479851`, edge-AA `a9de44123e3cb1ff`), and today's must flag 0.

**Measurement.** None at runtime. Gate: the bake fails on a reintroduced `textureSample` in a loop (prove it once
with a scratch shader). Later, FX2 (real `fxc.exe /T ps_5_1` under Wine) over the same corpus before a release.

**Risks.** False positives on a loop the compiler unrolls (a constant-bound loop FXC accepts): the warn mode
covers it; authors switch to `textureSampleLevel` anyway. Effort 1 day. Tooling only, no rebake (FX3: page).

## Exact diff (pass 110): FX1 in rank2-all.diff

In `~/opentes3-work/gfx-diffs-combined/rank2-all.diff`. `wgsl-bake.mjs` exports `fxcLoopSamples(wgsl)` (fn bodies
by brace matching, call graph within the module, `loop`/`for`/`while` bodies; comments stripped) and
`fxcCheckMode(env)`; `bake()` pushes `{step: 'fxc loop sample'}` failures for each fragment module, or prints
`FXC WARN` under `OMW_WGSL_FXC_CHECK=warn`. webgpu-wgsl.test.ts: unit shapes (bloomlinear, edge-AA two helpers
deep, for/Bias, while/Compare, a clean module with every allowed form), the bake wiring, and a corpus case over
the manifest's fragment modules (skips without a local bake). Parity: on the main checkout's pre-fix bake
(165 modules) it flags exactly the predicted 3; the scan only reads, no output hash changes. All 14 local bakes
are pre-fix (stale); prototype bakes add ssao +3, volfog +1, hdr +2, intgfx +6 hits. FX3 (count FXC clients) is
not in this patch.
