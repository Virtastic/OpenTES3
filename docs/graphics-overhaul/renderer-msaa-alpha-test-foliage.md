# MSAA breaks alpha-tested foliage on both renderers (OT3-1601)

**Status (pass 121): MERGED** on OpenTES3 as c15bc2b0f (OT3-1601), rides hotfix 10 (engine rebake). Proof due:
s1010/s1013 on WebGPU and WebGL2 after that bake.

Pass 120, 2026-12-04. Research by code read and the existing sweep logs; no run. Priority P2 (MSAA is off by default,
reachable with `?aa=` and the settings; not a regression against live). Ready patch: the diff at the end
(`~/opentes3-work/gfx-diffs-combined/renderer-msaa-alpha-test-foliage.diff`, sha256 `f301b4bd8915`).

## What the sweep saw
hbada13b8, s1010 `msaa-bloom-inland` and s1013 `smoke-msaa` (`?aa=4`): ssim 0.77-0.78, the diff only in tree canopies.
WebGL2 draws the leaf cards as solid dark quads; WebGPU draws bare branches.

## The cause: one setting, two different failures
The page sets `[Shaders] antialias alpha test = true` (play/index.html:3630). With `antialiasing > 1`,
`MWRender::shouldConvertAlphaTestToAlphaToCoverage()` (openmw/apps/openmw/mwrender/util.cpp:80) returns true on every
build except `__EMSCRIPTEN__ && !OMW_WEBGPU`. The harness, and any future WebGPU release, runs the dual engine
(`OMW_WEBGPU=1`), so the conversion is ON for both renderers. ShaderVisitor (shadervisitor.cpp:752) then sets
`GL_SAMPLE_ALPHA_TO_COVERAGE` and `alphaToCoverage=1`, and `alphaTest()` in lib/material/alpha.glsl no longer
discards: for GREATER/GEQUAL it returns `coverageAlpha = (alpha - ref) / fwidth(alpha) + 0.5` and leaves the cut-out
to the sample mask.

1. **WebGL2: the scene target is single-sample.** `PostProcessor::createObjectsForFrame` forces
   `effectiveSamples = 1` under `__EMSCRIPTEN__` (postprocessor.cpp:601-607: WebGL2 cannot resolve multisampled depth
   into a texture). Alpha-to-coverage does nothing without a multisampled draw buffer, there is no discard, blending is
   off, so every texel of the card is written. The transparent texels of Morrowind's leaf textures are dark, hence the
   solid dark quads. The util.cpp comment "its WebGL2 fallback keeps this desktop rule" is the bug: the desktop rule
   assumes the MSAA FBO that the web never builds.
2. **WebGPU: the module is not baked.** The WebGPU scene does render at 4x and keeps A2C (wg_post.hpp
   `alphaToCoverageAllowed`, wgpu_scene.cpp:4470), but the WGSL corpus (wasm-build/webgpu/permutations.mjs:135, :220)
   bakes an `alphaToCoverage=1` objects module only for `alphaFunc=GEQUAL` ('alpha-tested+a2c', 'grass+a2c'). Retail
   flora uses GREATER ('alpha-tested greater' exists, without a2c). The fragment key misses, the bridge logs
   `[gpu] wgsl miss` and skips the draw (wgpu_scene.cpp:1422). Evidence: `~/opentes3-work/logs/wg-b7c67860-evidence/`,
   `[gpu] wgsl miss: compatibility/objects.frag e7d348babc53f29a` appears in exactly the two MSAA clients
   (`client-soft-gpu-smoke-msaa-*.log`, `client-pp-gpu-msaa-*.log`) and in no non-MSAA client. The vertex module
   hits because its expanded source does not depend on `alphaToCoverage` (the hash is of the source).

## The fix (FX1, recommended): no A2C on the web
`shouldConvertAlphaTestToAlphaToCoverage()` returns false for every `__EMSCRIPTEN__` build. Both renderers then use
the plain alpha test (discard), which is what the non-MSAA path does and what s1010/s1013's non-MSAA pairs already
prove correct (ssim 0.97-0.99). `shouldAddMSAAIntermediateTarget()` (the water/sky RTT resolve) is unchanged.
- Player gets: correct trees, bushes, fences and hair with `?aa=` or the AA setting on, on both renderers.
- Cost: none per frame (discard instead of coverage). Look: leaf edges under MSAA are hard cut-outs, as with MSAA off;
  the post AA pass (rank 3, OT3-1068) still smooths them.
- Risk: none for multiplayer; engine rebake needed (C++). No shader or mirror change (no fsroot copy, OT3-248 n/a).
  Does not touch any of the six APPROVE-PATCHES diffs (none edits util.cpp); applies in any order.
- Proof: s1010 + s1013 on a WebGPU harness (`HARNESS_RENDERER=webgpu`), pairs msaa-bloom-inland and smoke-msaa at
  ssim >= 0.80, no `[gpu] wgsl miss: compatibility/objects.frag` in the MSAA clients.

## Later, if smooth leaf edges under MSAA are wanted (FX2, not recommended now)
Only WebGPU can do it (WebGL2 has no MSAA scene under post). It needs all of: a runtime renderer test instead of the
compile-time one (the setting is read at RenderingManager construction; `omw::wg::device() || deviceStarting()` is the
only signal and its timing at that point is unproven); A2C modules for GREATER, LESS and LEQUAL in permutations.mjs
for objects, groundcover and the FORCE_OPAQUE variants; a rebake of the corpus; and a look call. Effort M, P3.

## Patch (checked: `git apply --check` clean on a fresh archive of a5da1213c; the new test passes with it and fails
without it; `tsc --noEmit` adds no error)

```diff
diff --git a/openmw/apps/openmw/mwrender/util.cpp b/openmw/apps/openmw/mwrender/util.cpp
index b64c27e..a8d17e9 100644
--- a/openmw/apps/openmw/mwrender/util.cpp
+++ b/openmw/apps/openmw/mwrender/util.cpp
@@ -79,12 +79,17 @@ namespace MWRender
 
     bool shouldConvertAlphaTestToAlphaToCoverage()
     {
-#if defined(__EMSCRIPTEN__) && !defined(OMW_WEBGPU)
+#if defined(__EMSCRIPTEN__)
+        // OT3-1601: never on the web, either renderer. A2C makes alphaTest() (lib/material/alpha.glsl)
+        // RETURN a coverage alpha instead of discarding, so the cut-out is only made by the sample
+        // mask. (1) WebGL2, the dual engine's default: PostProcessor renders the scene single-sample
+        // on Emscripten (effectiveSamples = 1, postprocessor.cpp), so GL ignores the A2C mode and the
+        // leaf cards' transparent texels draw opaque -- the solid dark quads of s1010/s1013 msaa.
+        // (2) WebGPU: the bake has the alphaToCoverage=1 module only for GEQUAL (permutations.mjs
+        // 'alpha-tested+a2c'); retail flora is GREATER, so its fragment is a "[gpu] wgsl miss" and
+        // the leaves are not drawn. Plain alpha test is correct on both, MSAA or not.
         return false;
 #else
-        // The opt-in WebGPU engine renders the scene with 4x MSAA under post when antialiasing > 1
-        // and drops A2C at one sample itself (wg_post alphaToCoverageAllowed); its WebGL2
-        // fallback keeps this desktop rule.
         return shouldAddMSAAIntermediateTarget();
 #endif
     }
diff --git a/server/test/web-msaa-alpha-test.test.ts b/server/test/web-msaa-alpha-test.test.ts
new file mode 100644
index 0000000..8f4e4b1
--- /dev/null
+++ b/server/test/web-msaa-alpha-test.test.ts
@@ -0,0 +1,27 @@
+// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
+// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
+// OT3-1601: under MSAA ([Video] antialiasing > 1 with [Shaders] antialias alpha test = true) the web
+// engine must keep alpha-tested foliage on plain alpha test. Alpha-to-coverage needs a multisampled
+// scene target (WebGL2 renders the scene single-sample on Emscripten) and an alphaToCoverage=1 WGSL
+// module for every alpha func (the bake has GEQUAL only). Skips when openmw/ is absent (the server image).
+
+import test from 'node:test';
+import assert from 'node:assert/strict';
+import { existsSync, readFileSync } from 'node:fs';
+import { join } from 'node:path';
+
+const ROOT = join(import.meta.dirname, '..', '..');
+const UTIL = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'util.cpp');
+const opts = existsSync(UTIL) ? {} : { skip: 'openmw/ is not part of the server image' };
+
+test('the web engine never converts alpha test to alpha-to-coverage (OT3-1601)', opts, () => {
+  const src = readFileSync(UTIL, 'utf8');
+  const fn = src.slice(src.indexOf('bool shouldConvertAlphaTestToAlphaToCoverage()'));
+  assert.ok(fn.length > 0, 'shouldConvertAlphaTestToAlphaToCoverage not found');
+  const body = fn.slice(0, fn.indexOf('\n    }\n'));
+  const web = /#if defined\(__EMSCRIPTEN__\)\s*\n([\s\S]*?)#else/.exec(body);
+  assert.ok(web, 'no plain __EMSCRIPTEN__ branch (an OMW_WEBGPU exception brings OT3-1601 back)');
+  const branch = web[1] ?? '';
+  assert.match(branch, /^\s*return false;\s*$/m);
+  assert.doesNotMatch(branch, /shouldAddMSAAIntermediateTarget/);
+});
```
