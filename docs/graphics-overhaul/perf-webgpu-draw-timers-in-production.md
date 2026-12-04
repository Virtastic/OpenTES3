# The WebGPU path still spends 0.6-0.8 ms a frame reading the clock (pass 44, profile read)

Priority: P2 (WT1), P3 (WT2, WT3). Engine C++ only (`wasm-build/webgpu/`): engine rebake, no peer change, no assets,
no licence questions. WebGPU renderer only; WebGL2 is not affected.

Topic checked on the way: **GC is not a frame cost today.** In the same profiles the garbage collector is
0.00-0.05 ms a frame on both renderers (frame-profile `byKind.gc`), the main-thread V8 GC events are under 1 ms
over 4 s, and the WebGPU bridge reuses its scratch vectors and caches pipelines and bind groups (`wgpu_scene.cpp`
header). The pass replay (`omw_wg_pass_replay_js`) builds two heap views and three closures per call, about 12 calls
a frame: negligible. No note is needed on allocation; the cost found instead is the clock.

## What we have now

- OT3-983 added a per-frame cost breakdown (`[gpu] perf` every 5 s, `globalThis.__omwWgpuPerf`). Every timer is
  `emscripten_get_now()`, a wasm -> JS call to `performance.now()`.
- OT3-1023 (`01b9445ba`, 2026-11-30) sampled it: `DrawTimeSampler::kEvery = 8` (`wg_perf.hpp:546`), so one
  `Scene::draw` in 8 is timed, with five clock reads each (the bridge's gather stamp in
  `osg_wgpu_bridge.cpp:2866`, drawMs start and end, bindMs start and end, `wgpu_scene.cpp:4090-4404` and the same in
  the kept-draw path around 4695). `flushPass` times each replay (`:1295`), and frame start, submit and end read it
  once each. The comment estimates 0.11 us a read, measured in node 26.
- **It is always on**, in production too: nothing gates `timed` on a debug flag or test hooks.
- **Measured in the browser** (Dec 1 profiles, `~/opentes3-work/logs/wg10-2-webgpu-sky/`, after OT3-1023):

  | run | draws/frame | timed/frame | `_emscripten_get_now` self ms/frame |
  |---|---|---|---|
  | WebGPU east-up | 2,313 | 289 | 0.84 |
  | WebGPU street | | | 0.58 |
  | WebGL2 street / east-up (reference) | | | 0.12 / 0.10 |

  About 1,500 reads a frame cost 0.84 ms: **about 0.55 us a read in Chrome**, five times the node estimate (Chrome's
  `performance.now()` is coarsened and goes through a bindings call; the wasm-to-JS wrapper is on top). The
  profile's callers are two wasm functions (one per draw path), consistent with the per-draw timers, plus
  `clock_time_get` (OSG's timer, which WebGL2 pays too). So the sampling saved most of OT3-1020's cost but still
  leaves 0.5-0.7 ms a frame of pure measurement on WebGPU, about 3-4% of a 19 ms frame, and the WebGPU-vs-WebGL2
  CPU gap the parity work is chasing (`archive/renderer-parity-measured-overhaul.md`) includes it.

## Improvement

- **WT1 (P2): time draws only when someone reads the numbers.** Make `timedNext()` false unless the perf breakdown
  is asked for: a URL switch (`?wgperf=1`) or test hooks, read once at `beginFrame` like `passBatching`. The
  harness and `frame-profile.mjs` / `perf-ab.mjs` turn it on; players never pay. `frameMs` and `submitMs` (three
  reads a frame) stay on for the telemetry line. Unit test: with the switch off `DrawTimeSampler` reports zero timed
  draws and `drawCalls` still counts (`server/test/webgpu-perf.test.ts` style, or the `wg_perf_test.cpp` host test).
  Saves 0.5-0.7 ms a frame on the A750 laptop, more on slower CPUs.
- **WT2 (P3): if timing must stay on, sample by frame, not by draw.** Time every draw of one frame in 64 (the same
  reads, 1/64 of the frames) so the other 63 frames make none. Same sums after scaling, coarser per-frame variance.
- **WT3 (P3): one read per timed draw.** Replace the separate drawMs and bindMs start/end pairs with consecutive
  stamps (gather start, bind start, bind end = draw continues, draw end) shared between the two sums: four reads
  become three, or two if gather is folded in. Only matters if WT1 is not taken.

## Cost and measurement

- Effort: WT1 a few hours with the test. Cost-saving on every tier: allowed by default even on low.
- Measure: `wasm-build/frame-profile.mjs` on WebGPU, `_emscripten_get_now` self ms/frame and the `draw` phase,
  switch on against off, same bake and view. Expected: ~0.1 ms left (the WebGL2 level).

## Risks

- Browser: none; the timers have no effect on rendering.
- MP: none.
- Tooling: anything that reads `__omwWgpuPerf.drawMs/bindMs/gatherMs` (the s989/s990 WebGPU entries, `renderer-ab.mjs`)
  must pass the switch, or those fields go to 0. List them before the change (`grep -rn "drawMs\|bindMs\|gatherMs"
  wasm-build server/test`).

## Implementation spec (pass 53, OT3-1503): WT1

Code read at `9df2b86a9`.
**Re-checked at `8e6edefa0` (pass 95).** No commit touched `wasm-build/webgpu/` since `9df2b86a9`. One shift:
`class DrawTimeSampler` is now `wg_perf.hpp:554` (was :553); `timedNext()` :559, `tick()` :561, `passBatchingWanted`
:445 unchanged. `wgpu_scene.cpp` refs hold: `drawTimes.tick` :4090 and :4695, `I.bindResources` :4402,
`drawTimedNext` :3621, `passBatching` read :3687 (spec said ~3676: that is the block start), bridge gather stamp
`osg_wgpu_bridge.cpp:2866`. OT3-1538 (82dc48752, 9f5cc2bc3) changed `leafUniform` only; no effect on WT1. Risks
unchanged.
- `class DrawTimeSampler` (`wasm-build/webgpu/wg_perf.hpp:553`): `kEvery = 8`, `timedNext()` (:559), `tick()`
  (:561), `scale()`.
- Users: `Scene::draw` (`wgpu_scene.cpp` ~4088, `I.drawTimes.tick(I.perf)` and the `DrawTimer` RAII),
  bindMs around `I.bindResources` (~4400), the kept-draw path (~4695), `Scene::drawTimedNext()` (:3621) read by
  the bridge's gather stamp (`osg_wgpu_bridge.cpp:2866`).
- Readers of `drawMs/bindMs/gatherMs`: `wasm-build/renderer-ab.mjs`, `wasm-build/mp-scenarios/
  s989-renderer-ab.mjs`, `server/test/webgpu-perf.test.ts`, `wasm-build/webgpu/test/wg_perf_test.cpp`,
  `tools/osg-bench/osg_bench.cpp`, `tools/scene-bench/build.sh`.

**The change.**
1. `wg_perf.hpp`: `DrawTimeSampler` gains `bool enabled = false;`; `timedNext()` returns
   `enabled && mCalls % kEvery == 0`; `tick()` unchanged otherwise (still counts `drawCalls`). Add
   `inline bool drawTimersWanted(int url, int flag)` beside `passBatchingWanted` (:445): on when `url == 1` or
   `flag == 1`, off otherwise.
2. `wgpu_scene.cpp` `beginFrame` (~3676, next to the `passBatching` read): read once `?wgperf=([01])` and
   `globalThis.__omwWgpuPerfTimers`, set `I.drawTimes.enabled`, print `[gpu] draw timers: off (?wgperf=1 to
   time draws)`. `frameMs`/`submitMs` stay unconditional.
3. `scale()`: with no timed draw the sums stay 0 (already the case: `k = 0`). The `[gpu] perf` line prints
   `drawMs=-` style when disabled so a reader cannot take 0 as a measurement.
4. Tooling: `renderer-ab.mjs`, `s989-renderer-ab.mjs`, `frame-profile.mjs`, `perf-ab.mjs`, `webgpu-accept*.mjs`
   add `wgperf=1` to their WebGPU URLs (or set `__omwWgpuPerfTimers = true` in their init script).

**Rollback switch.** `?wgperf=1` (or the global) restores today's behaviour exactly.

**Parity check.** No render effect. Unit tests: `wg_perf_test.cpp` (disabled sampler: `timedDraws == 0`,
`drawCalls` counted, enabled sampler unchanged), `server/test/webgpu-perf.test.ts` parses the `-` form. s989
WebGPU image diff max 0.

**Measurement.** `frame-profile.mjs` WebGPU without `wgperf`: `_emscripten_get_now` self <= 0.15 ms/frame (from
0.58-0.84; WebGL2 level 0.10-0.12). Effort a few hours. Engine rebake.

**Risks.** Only tooling silently reading 0s: the `-` output and the grep list above cover it.

## Ready-to-apply diff (pass 99, OT3-1503)

Written against `f0b2b94a2` (refs unchanged since pass 95: `DrawTimeSampler` `wg_perf.hpp:554`, `passBatchingWanted`
:445, the `passBatching` read block `wgpu_scene.cpp:3676-3691`, the `drawTimes` member :939, the `scale()` call
:3817). **Not applied: notes only.** Apply with `git apply` from the repo root, then fix offsets if a later commit moved
the context. It is the smallest WT1: the sampler gets an `enabled` gate, `beginFrame` reads the switch once, and the
frame publishes whether its draw sums are real. `frameMs`/`submitMs` and every `drawCalls` count stay as today.

**The switch.** On when the URL has `?wgperf=1`, or `globalThis.__omwWgpuPerfTimers === true`; `?wgperf=0` forces it
off (the URL wins, as `wgbatch`). With neither, the default is **on in a TEST_HOOKS bake** (`OMW_TEST_HOOKS` is in
the global `CMAKE_CXX_FLAGS`, `configure-openmw.sh:80`, so it reaches `wgpu_scene.cpp`) and **off in a release bake**
(`deploy/build-prod.sh` builds `TEST_HOOKS=0`). So every harness scenario and perf tool on `morrowind:test` keeps
today's numbers with no tooling edit, and players never pay. A tool that profiles a release-style build passes
`wgperf=1`.

```diff
--- a/wasm-build/webgpu/wg_perf.hpp
+++ b/wasm-build/webgpu/wg_perf.hpp
@@ -449,6 +449,21 @@
         return true;
     }
 
+    // OT3-1503 (WT1): whether Scene::draw times its calls (drawMs, gatherMs, bindMs: about 1,500
+    // performance.now() reads a frame, 0.6-0.8 ms in Chrome). `url` is ?wgperf=0|1 (-1 absent), `flag`
+    // globalThis.__omwWgpuPerfTimers (1 true, 0 false, -1 unset), `testBuild` 1 in an OMW_TEST_HOOKS
+    // bake. The URL wins, then the flag; with neither, a test bake times and a release bake does not.
+    inline bool drawTimersWanted(int url, int flag, int testBuild)
+    {
+        if (url == 0 || url == 1)
+            return url == 1;
+        if (flag == 0 || flag == 1)
+            return flag == 1;
+        return testBuild == 1;
+    }
+
     // ---- the per-frame breakdown ---------------------------------------------------------------------
     struct FramePerf
     {
@@ -554,9 +569,13 @@
     class DrawTimeSampler
     {
     public:
         static constexpr std::uint64_t kEvery = 8;
-        // Whether the next tick() is a timed call.
-        bool timedNext() const { return mCalls % kEvery == 0; }
+        // OT3-1503: off, no call is timed (drawCalls still counts, timedDraws stays 0, scale() zeroes
+        // the sums). Scene::beginFrame sets it once from drawTimersWanted().
+        bool enabled = true;
+        // Whether the next tick() is a timed call.
+        bool timedNext() const { return enabled && mCalls % kEvery == 0; }
         // One Scene::draw call; true when it is timed. Counted into `f` (drawCalls, timedDraws).
         bool tick(FramePerf& f)
         {
--- a/wasm-build/webgpu/wgpu_scene.cpp
+++ b/wasm-build/webgpu/wgpu_scene.cpp
@@ -936,6 +936,8 @@
         double frameStartMs = 0;
         // OT3-1023: which Scene::draw calls are timed (drawMs, gatherMs, bindMs).
         omw::wg::perf::DrawTimeSampler drawTimes;
+        // OT3-1503: -1 not read yet; beginFrame reads ?wgperf / __omwWgpuPerfTimers once.
+        int drawTimers = -1;
         std::uint64_t glSkippedSeen = 0; // OT3-983: omw::wg::hiddenGlSkippedCalls() at the last frame end
         std::uint64_t keptSeen = 0; // OT3-1025: omw::wg::perf::gUniformAnswersKept at the last frame end
@@ -3690,6 +3692,30 @@
                                : "off (direct emdawnwebgpu calls: ?wgbatch=0 or __omwWgpuBatch = false)");
         }
+        if (I.drawTimers < 0)
+        {
+            // OT3-1503 (WT1): the per-draw timers cost 0.6-0.8 ms a frame in Chrome; only a reader of
+            // drawMs/gatherMs/bindMs pays for them.
+            const int url = EM_ASM_INT({
+                var m = /[?&]wgperf=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
+                return m ? (m[1] === "1" ? 1 : 0) : -1;
+            });
+            const int flag = EM_ASM_INT({
+                var b = globalThis.__omwWgpuPerfTimers;
+                return b === true ? 1 : b === false ? 0 : -1;
+            });
+#ifdef OMW_TEST_HOOKS
+            const int testBuild = 1;
+#else
+            const int testBuild = 0;
+#endif
+            I.drawTimers = omw::wg::perf::drawTimersWanted(url, flag, testBuild) ? 1 : 0;
+            I.drawTimes.enabled = I.drawTimers == 1;
+            std::printf("[gpu] draw timers: %s\n",
+                I.drawTimers ? "on (drawMs/gatherMs/bindMs sampled; ?wgperf=0 to stop)"
+                             : "off (drawMs/gatherMs/bindMs not measured; ?wgperf=1 to time draws)");
+        }
         if (I.arenaMode < 0)
         {
@@ -3855,2 +3881,4 @@
                 EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { timed: $0, bgMemo: $1 }); },
+                // OT3-1503: drawTimers 0 = drawMs/gatherMs/bindMs are not measurements, only zeros.
+                EM_ASM({ globalThis.__omwWgpuPerf.drawTimers = $0; }, I.drawTimers);
```

(The last hunk goes after the full `timed`/`bgMemo` statement, whose argument line is cut here; place it after that
statement's `;`. `git apply --recount` handles the counts if the context is pasted with the real argument line.)

**The tests that prove it** (cheap, no bake):

```diff
--- a/wasm-build/webgpu/test/wg_perf_test.cpp
+++ b/wasm-build/webgpu/test/wg_perf_test.cpp
@@ (after drawTimes()) @@
+// OT3-1503 (WT1): a disabled sampler times nothing but still counts; the switch's precedence.
+static void drawTimersOff()
+{
+    DrawTimeSampler s;
+    s.enabled = false;
+    FramePerf f;
+    for (int i = 0; i < 1477; ++i)
+    {
+        CHECK(!s.timedNext());
+        CHECK(!s.tick(f));
+    }
+    CHECK(f.drawCalls == 1477 && f.timedDraws == 0);
+    f.drawMs = 1.0;
+    DrawTimeSampler::scale(f);
+    CHECK(f.drawMs == 0.0);
+    CHECK(drawTimersWanted(1, 0, 0) && !drawTimersWanted(0, 1, 1)); // the URL wins
+    CHECK(drawTimersWanted(-1, 1, 0) && !drawTimersWanted(-1, 0, 1)); // then the flag
+    CHECK(drawTimersWanted(-1, -1, 1) && !drawTimersWanted(-1, -1, 0)); // test bake on, release off
+}
@@ int main() @@
     drawTimes();
+    drawTimersOff();
```

`webgpu-logic.test.ts` compiles and runs `wg_perf_test.cpp`, so `ci/capped.sh 4 -- npx tsx --test
test/webgpu-logic.test.ts` covers the host logic. The static guard (source read, skips without `wasm-build/`):

```ts
// server/test/webgpu-perf.test.ts, appended
test('OT3-1503: the per-draw timers are off in a release bake unless ?wgperf=1 or __omwWgpuPerfTimers asks', opts, () => {
  const perf = read('wg_perf.hpp');
  assert.match(perf, /bool timedNext\(\) const \{ return enabled && mCalls % kEvery == 0; \}/);
  assert.match(body(perf, 'inline bool drawTimersWanted('), /return testBuild == 1;/);
  const scene = read('wgpu_scene.cpp');
  const begin = body(scene, 'bool Scene::beginFrame(');
  assert.match(begin, /\[\?&\]wgperf=\(\[01\]\)/);
  assert.match(begin, /globalThis\.__omwWgpuPerfTimers/);
  assert.match(begin, /#ifdef OMW_TEST_HOOKS\s+const int testBuild = 1;\s+#else\s+const int testBuild = 0;/);
  assert.match(begin, /I\.drawTimes\.enabled = I\.drawTimers == 1;/);
  // frameMs and submitMs stay unconditional: no drawTimers test guards them.
  const end = body(scene, 'void Scene::endFrame()');
  assert.doesNotMatch(end, /if \(I\.drawTimers[^)]*\)[^;]*frameMs/);
  assert.match(end, /__omwWgpuPerf\.drawTimers = \$0/);
});
```

`bool Scene::beginFrame(` (`wgpu_scene.cpp:3654`) is the exact signature; the `passBatching` read sits in it at
:3676. **Proof after the bake:** a test bake's log still prints `[gpu] draw timers: on`, s989 WebGPU numbers unchanged;
`deploy/build-prod.sh` image with `frame-profile.mjs` and no `wgperf`: `[gpu] draw timers: off`,
`_emscripten_get_now` self <= 0.15 ms/frame (from 0.58-0.84), image diff 0. Tooling grep list from pass 53 needs no
edit because test bakes default on; only a profile of a release image must add `wgperf=1`.
