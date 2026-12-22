# WebGL2-vs-WebGPU pair verdicts: the sky band (maintainer decision, OT3-1450, pass 134)

Notes only. The diff below is NOT applied: changing a parity bar is the maintainer's call.

## What we have now
- `_abrun.mjs pairRow` (s1010, s1011, s1012, s1013) and `_webgpuab.mjs writeSheet` compare the WebGL2 and the
  WebGPU shot of one view over the **whole frame** (`image-diff.mjs compareImages`, 2x downscale) and judge it
  against `PAIR` in `webgpu-accept.mjs`: ssim >= 0.80 and <= 10% of pixels differ (s989's provisional bar).
- The two clients run one after the other, minutes apart. The clock is frozen, but clouds and sky light drift
  with wall time (pass 133, the s1545/s1546 flaw). On the horizon views about a fifth of the frame is sky.
- The one recorded pair fail: s1010 `msaa-msaa-bloom-inland`, sweep bada13b8 (`~/opentes3-work/logs/sweep-bada13b8*.log`):
  ssim 0.7734 / 17.1% differ, then 0.7795 / 16.9% on the retry. **Its frames were not kept** (only the log lines).

## Fixture: the kept s1010 pair set (wg-b7c67860 evidence, 2026-11-30, all frames read-only, copied to scratch)
Computed with the diff below applied in a scratch tree (`pairRow`, `SKY_BAND` 0.2 = top 127 of 633 rows).
Debug (depth-view) pairs left out: they failed that run for an unrelated reason (WebGL2 depth view broken there).

| pair | whole frame (today's verdict) | A: ground, top fifth left out | B: sky band alone |
|---|---|---|---|
| live-none-inland | 0.8576 / 8.5% | 0.8772 / 7.6% | 0.7771 / 12.2% |
| live-adjustments-inland | 0.8651 / 8.6% | 0.8750 / 8.1% | 0.8331 / 10.8% |
| live-bloom-inland | 0.8588 / 8.6% | 0.8768 / 7.6% | 0.7881 / 12.8% |
| live-back-inland | 0.8606 / 8.6% | 0.8800 / 7.6% | 0.7866 / 12.7% |
| msaa-msaa-bloom-inland | 0.9398 / 3.8% | 0.9410 / 3.5% | 0.9406 / 4.7% |
| live-none-street | 0.9287 / 4.1% | 0.9342 / 2.8% | 0.9025 / 9.5% |
| live-adjustments-street | 0.9243 / 4.4% | 0.9283 / 3.0% | 0.9107 / 10.1% |
| live-bloom-street | 0.9214 / 4.3% | 0.9302 / 3.0% | 0.8889 / 9.7% |
| live-back-street | 0.9280 / 4.4% | 0.9318 / 3.0% | 0.9109 / 10.0% |
| msaa-msaa-bloom-street | 0.9600 / 0.5% | 0.9567 / 0.4% | 0.9668 / 1.1% |

What it says:
- The sky band IS the noisiest part: 9.5-12.8% of its pixels differ on the live pairs against 2.8-8.1% below it.
  Leaving it out lowers the share by 0.3-1.4 points and raises ssim by up to 0.02. No verdict changes here
  (every pair already passed under both options).
- **The 17.1% fail, under option A:** the masked share is (0.171 - 0.2 s) / 0.8 for a sky band where a share s
  differs. It drops to 10% only if s >= 45.5%, about 3.5x the worst sky band measured above (12.8%). So sky drift
  alone very likely does not explain the fail; most of its difference sat below the horizon (MSAA + bloom on the
  land). Option A would probably not have turned it green, and it must not be sold as the fix for it.
- The kept pass of the same pair (3.8%) against the fail (17.1%) on the same view is the bigger signal: the pair
  is unstable between runs. That needs the failing frames, which the harness does not keep.

## The options
- **A. Judge on the ground band** (`PAIR_JUDGE=ground`): the verdict ignores the top fifth. Hides real sky bugs
  (a wrong sky colour on WebGPU would pass), and the fixture shows it buys at most 1.4 points.
- **B. Report the sky band apart, keep today's bar** (the diff as written, default `whole`): every row and the
  contact sheet get a note "ground ...; sky band alone ...". No verdict changes; the next fail says at once
  whether the sky caused it.
- **C. Change nothing.**

Recommendation: **B**, plus keep the pair frames of a failing run in the evidence dir (they were lost for
bada13b8). Switch to A only if a later fail shows a sky band over 45% with the ground under 10%.

## The ready diff (option B; option A = run with `PAIR_JUDGE=ground`, or change the default)
Checked: applies clean on 2e3147ceb; on the kept frames, `pairRow` reproduces today's whole-frame numbers exactly
and adds the two bands (the table above). `_webgpuab.mjs writeSheet` (s989/s992/s1000/s1001) calls
`compareImages` directly and is not covered; it would take the same three lines if B is approved.

```diff
diff --git a/wasm-build/mp-scenarios/_abrun.mjs b/wasm-build/mp-scenarios/_abrun.mjs
index 4d0555e98..310e1264a 100644
--- a/wasm-build/mp-scenarios/_abrun.mjs
+++ b/wasm-build/mp-scenarios/_abrun.mjs
@@ -13,7 +13,7 @@ import { compareImages, decodePng, diffImage, encodePng, sceneStats } from '../i
 import { poseCheck } from '../look-ab.mjs';
 import { webgpuMode } from '../gpu-modes.mjs';
 import { gpuFaults } from '../webgpu-walk.mjs';
-import { acceptSheet, chainCommands, chainIs, chainOfMirror, pairVerdict } from '../webgpu-accept.mjs';
+import { acceptSheet, chainCommands, chainIs, chainOfMirror, PAIR_JUDGE, pairVerdict, SKY_BAND } from '../webgpu-accept.mjs';
 import { forceWeather, pinHour, pinViewDistance, poseNow, reachPose, settleScene, setupCamera } from './_fixedpose.mjs';
 
 export const RENDERERS = ['webgl2', 'webgpu'];
@@ -126,13 +126,21 @@ export async function setChain(ctx, c, want, timeoutMs = 20_000) {
 }
 
 /** Two PNGs compared, the heat map written to `diffPath`: { ssim, diffShare, meanDelta } or { error }. */
-export function comparePngs(a, b, diffPath = null) {
+export function comparePngs(a, b, diffPath = null, { bands = false } = {}) {
   if (!a || !b || !existsSync(a) || !existsSync(b)) return { error: 'a screenshot is missing' };
   try {
     const ia = decodePng(readFileSync(a)), ib = decodePng(readFileSync(b));
     const cmp = compareImages(ia, ib);
     if (diffPath) writeFileSync(diffPath, encodePng(diffImage(ia, cmp)));
-    return { ssim: cmp.ssim, diffShare: cmp.diffShare, meanDelta: cmp.meanDelta, lumShift: cmp.lumShift };
+    const out = { ssim: cmp.ssim, diffShare: cmp.diffShare, meanDelta: cmp.meanDelta, lumShift: cmp.lumShift };
+    if (bands) {
+      const cut = Math.round((ia.height * SKY_BAND) / 2) * 2; // even, so the 2x downscale keeps rows paired
+      const rows = (img, y0, y1) => ({ width: img.width, height: y1 - y0, data: img.data.subarray(y0 * img.width * 4, y1 * img.width * 4) });
+      const pick = (c) => ({ ssim: c.ssim, diffShare: c.diffShare });
+      out.ground = pick(compareImages(rows(ia, cut, ia.height), rows(ib, cut, ib.height)));
+      out.sky = pick(compareImages(rows(ia, 0, cut), rows(ib, 0, cut)));
+    }
+    return out;
   } catch (e) {
     return { error: errMsg(e) };
   }
@@ -142,10 +150,15 @@ export function comparePngs(a, b, diffPath = null) {
  *  inside `dir`; `opts`: { t (thresholds), poseApart, notes }. */
 export function pairRow(dir, name, what, glFile, gpuFile, opts = {}) {
   const diff = `diff-${name}.png`;
-  const cmp = comparePngs(glFile && join(dir, glFile), gpuFile && join(dir, gpuFile), join(dir, diff));
-  const v = pairVerdict(cmp, { t: opts.t, poseApart: opts.poseApart ?? null });
+  const cmp = comparePngs(glFile && join(dir, glFile), gpuFile && join(dir, gpuFile), join(dir, diff), { bands: true });
+  const judged = PAIR_JUDGE === 'ground' && cmp.ground ? cmp.ground : cmp;
+  const v = pairVerdict(judged, { t: opts.t, poseApart: opts.poseApart ?? null });
+  const r2 = (x) => Math.round(x * 1000) / 10;
+  const bandNote = cmp.ground ? [`ground (top ${r2(SKY_BAND)}% left out): ssim ${cmp.ground.ssim}, ${r2(cmp.ground.diffShare)}% differ; `
+    + `sky band alone: ssim ${cmp.sky.ssim}, ${r2(cmp.sky.diffShare)}% differ; judged on ${PAIR_JUDGE}`] : [];
   return { name, what, webgl2: glFile, webgpu: gpuFile, diff: cmp.error ? null : diff, ssim: cmp.ssim ?? null, diffShare: cmp.diffShare ?? null,
-    poseApart: opts.poseApart ?? null, pass: v.pass, reasons: v.reasons, notes: opts.notes ?? [] };
+    ground: cmp.ground ?? null, sky: cmp.sky ?? null, judged: PAIR_JUDGE,
+    poseApart: opts.poseApart ?? null, pass: v.pass, reasons: v.reasons, notes: [...(opts.notes ?? []), ...bandNote] };
 }
 
 /** Distance (u) between two read-back poses, or null. */
diff --git a/wasm-build/webgpu-accept.mjs b/wasm-build/webgpu-accept.mjs
index 2f84d25d9..441321f8c 100644
--- a/wasm-build/webgpu-accept.mjs
+++ b/wasm-build/webgpu-accept.mjs
@@ -16,6 +16,13 @@ import { isScene } from './webgpu-walk.mjs';
 
 /** The pair thresholds (s989's provisional ones: ssim >= 0.80, <= 10 % of pixels differ). */
 export const PAIR = { minSsim: 0.8, maxDiffShare: 0.1 };
+// OT3-1450 / OT3-1065 pass 134: the two clients of a pair shoot minutes apart, and the sky (clouds,
+// sky light) drifts with wall time even on a frozen clock. Every pair is also measured with the top
+// SKY_BAND of the frame left out (`ground`) and on that band alone (`sky`, reported, never judged).
+// PAIR_JUDGE picks what the verdict reads: 'whole' (today's bar, the default until the maintainer
+// says otherwise) or 'ground'. Env PAIR_JUDGE overrides it for one run.
+export const SKY_BAND = 0.2;
+export const PAIR_JUDGE = process.env.PAIR_JUDGE === 'ground' ? 'ground' : 'whole';
 
 /** Seyda Neen at noon in Clear, as s989/s990 shoot it. */
 export const HOUR = 12;
```

Cost: two more `compareImages` calls per pair, harness CPU only. No rebake,
no engine change, runs on today's images.
