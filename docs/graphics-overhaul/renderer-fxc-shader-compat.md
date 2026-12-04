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
are pre-fix (stale); prototype bakes add ssao +3, volfog +1, hdr +2, intgfx +6 hits (6 distinct modules; exact fixes in `renderer-fxc-prototype-shaders.md`, pass 112). FX3 (count FXC clients) is
not in this patch.

## Where the shipped WGSL comes from (pass 111): no bake regenerates it

**Answer: neither the TEST bake (`~/opentes3-work/bake-tag.sh`) nor `deploy/build-prod.sh` regenerates the WGSL.
Both ship whatever `wasm-build/webgpu/wgsl/out/` holds in the checkout's working tree at build time, so both can
ship stale WGSL, and today they would.**

The path, step by step:

1. `wasm-build/webgpu/wgsl/out/` is **gitignored** (`.gitignore:190`). It is written only by a manual host run of
   `node wasm-build/webgpu/permutations.mjs && node wasm-build/webgpu/wgsl-bake.mjs` (`DEFAULT_OUT`,
   `wgsl-bake.mjs:68`); the bake's own header says "the default build never runs this".
2. `.dockerignore:50-60` keeps `wgsl-bake.mjs`, `wgsl-prep.mjs`, `.tools/` and `corpus.host.json` **out** of the
   build context and keeps `wgsl/{out,templates}` **in**. So the image cannot run the bake even if it wanted to.
3. `Dockerfile:37` `COPY wasm-build /build/wasm-build` copies the host's `out/` as it is.
4. `wasm-build/link-openmw.sh:255-263`: only when `OMW_WEBGPU=1` (`Dockerfile:68`, default 0) is `out/` preloaded
   into `openmw.data` at `/resources/shaders/wgsl`. If `out/` is missing it only prints a line and links anyway
   (the scene logs `[gpu] wgsl miss` and draws nothing).
5. `bake-tag.sh` `cd`s to the **main checkout** (`/home/mstavridis/openmw-web`) and runs `docker build` with
   `OMW_WEBGPU` passed through. `build-prod.sh:82` does the same for `$REPO`. Neither touches `wgsl/out`.

**State today (2026-12-04).** The main checkout's `out/` dates from 2026-12-01 22:59 (605 files). The FXC fix
`a349d66a8` (OT3-1498) changed `fsroot/resources/vfs/shaders/{edgeaa,bloomlinear}.omwfx` on 2026-12-03 23:08,
after it. `out/` still holds the three FXC-rejected fragment modules `a9de44123e3cb1ff` (edge-AA),
`6054c91f3902cb9e` and `2100c3a104479851` (bloomlinear). The module key is the hash of the expanded GLSL
(`hashSource`, `wgsl-bake.mjs:94`), so the fixed sources have new hashes that `out/` does not have. A WebGPU bake
from this tree therefore ships the old modules (dead weight) and **misses** edge-AA and bloomlinear: on every client
they log `wgsl miss` and draw nothing, and edge-AA is in every default chain (OT3-1068). The fix only reaches
WebGPU players after a host rebake of the WGSL. A bake with `OMW_WEBGPU=0` is unaffected: it ships no WGSL.

### Fix 1: bake-tag.sh (outside the repo, proposed lines only)

Insert before `laneA() {`:

```bash
# OT3-1500: wgsl/out is gitignored and the image cannot regenerate it (.dockerignore drops the
# bake tools), so a WebGPU bake ships whatever the host last baked. Rebake it from this HEAD.
if [ "${OMW_WEBGPU:-0}" = 1 ]; then
  echo "WGSL rebake start $(date -Is)"
  bash wasm-build/webgpu/fetch-shader-tools.sh > $L/bake-wgsl.log 2>&1 \
    && node wasm-build/webgpu/permutations.mjs >> $L/bake-wgsl.log 2>&1 \
    && node wasm-build/webgpu/wgsl-bake.mjs >> $L/bake-wgsl.log 2>&1 \
    || { echo "WGSL rebake FAILED"; tail -40 $L/bake-wgsl.log; exit 1; }
  echo "WGSL rebake OK $(date -Is) ($(ls wasm-build/webgpu/wgsl/out | wc -l) files)"
fi
```

It runs before both lanes, so the engine's `COPY wasm-build` sees the fresh `out/`. With FX1 (rank-2 patch) applied,
`wgsl-bake.mjs` also exits 1 on an implicit sample in a loop, so this step is the FXC gate too.

### Fix 2: deploy/build-prod.sh (exact diff, applied only in this note)

```diff
--- a/deploy/build-prod.sh
+++ b/deploy/build-prod.sh
@@ build_engine() {
 build_engine() {
   check_memory
+  # OT3-1500: wasm-build/webgpu/wgsl/out is gitignored and the image cannot bake it (.dockerignore
+  # drops the bake tools), so a WebGPU engine ships whatever the host last baked. Rebake from HEAD.
+  if [ "${OMW_WEBGPU:-0}" = 1 ]; then
+    run bash "$REPO/wasm-build/webgpu/fetch-shader-tools.sh"
+    run node "$REPO/wasm-build/webgpu/permutations.mjs"
+    run node "$REPO/wasm-build/webgpu/wgsl-bake.mjs"
+  fi
   run env DOCKER_BUILDKIT=1 docker build --network=host --build-arg CCACHE=1 ${OMW_WEBGPU:+--build-arg OMW_WEBGPU=$OMW_WEBGPU} \
     --build-arg TEST_HOOKS=0 -t "$ENGINE_TAG" -f "$REPO/Dockerfile" "$REPO"
 }
```

`run` prints the commands under `--dry-run`; `set -e` (top of the script) stops the build on a failed bake.

### Fix 3: guards (exact diffs, applied only in this note)

(a) `deploy/lib/verify-images.sh`, inside `verify_engine_image`'s `sh -c`, after the ICU checks. The preload
manifest in `openmw.js` lists each WGSL file by name, so a stale bake is visible without unpacking the data:

```diff
     if grep -q "\"/icudt68l.dat\"" "$d/openmw.js"; then echo "FAIL openmw.data carries the ICU data twice (/icudt68l.dat)"; exit 1; fi
+    # OT3-1500: FXC (Windows D3D12) rejects these modules (implicit sample in a loop, OT3-1498).
+    # Their presence means the WGSL was not rebaked after a349d66a8; the fixed shaders would miss.
+    for h in a9de44123e3cb1ff 6054c91f3902cb9e 2100c3a104479851; do
+      if grep -q "/resources/shaders/wgsl/$h\." "$d/openmw.js"; then echo "FAIL openmw.data carries FXC-rejected WGSL $h (stale wgsl/out: rerun wgsl-bake.mjs)"; exit 1; fi
+    done
     echo "ok   no omw_debug_* exports, no testHooks flag in the baked Lua, the demo in its own package ($d)"'
```

(b) New `server/test/wgsl-out-fresh.test.ts` (skips in the peer image, where `wasm-build/` is absent; runs in a
host `npm test`):

```ts
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1500: wasm-build/webgpu/wgsl/out is gitignored and every engine bake ships it as it is
// (link-openmw.sh, OMW_WEBGPU=1). It must not predate the shaders it was baked from, and it must
// not hold the modules FXC rejects (OT3-1498).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const OUT = join(ROOT, 'wasm-build', 'webgpu', 'wgsl', 'out');
const MANIFEST = join(OUT, 'manifest.json');
const opts = existsSync(MANIFEST) ? {} : { skip: 'no local WGSL bake (wasm-build/webgpu/wgsl/out)' };
const FXC_REJECTED = ['a9de44123e3cb1ff', '6054c91f3902cb9e', '2100c3a104479851'];

test('the baked WGSL holds no FXC-rejected module', opts, () => {
  const hits = readdirSync(OUT).filter((f) => FXC_REJECTED.some((h) => f.startsWith(h + '.')));
  assert.deepEqual(hits, [], 'stale wgsl/out: rerun permutations.mjs and wgsl-bake.mjs');
});

test('the baked WGSL is newer than the last shader commit', opts, (t) => {
  let last;
  try {
    last = Number(execFileSync('git', ['-C', ROOT, 'log', '-1', '--format=%ct', '--',
      'fsroot/resources/shaders', 'fsroot/resources/vfs/shaders'], { encoding: 'utf8' }).trim());
  } catch { return t.skip('no git history'); }
  const baked = Math.floor(statSync(MANIFEST).mtimeMs / 1000);
  assert.ok(baked >= last, `wgsl/out baked ${new Date(baked * 1000).toISOString()} predates the shader commit ${new Date(last * 1000).toISOString()}`);
});
```

The first test fails on the main checkout today (all three hashes present); the second fails too (12-01 bake,
12-03 shader commit). The mtime check is only a host heuristic (a fresh `git checkout` can make old shaders look
new, which errs toward a rebake); the verify-images grep is the hard gate on what actually ships. With FX1 applied,
its corpus case over the manifest also fails on this `out/`, so (b) is mostly the readable message.

**Priority P1**, part of OT3-1500: without Fix 1/2 the OT3-1498 fix never reaches WebGPU players, and the first
WebGPU bake after it ships edge-AA and bloomlinear as misses.
