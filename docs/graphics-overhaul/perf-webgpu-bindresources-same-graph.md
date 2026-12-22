# WebGPU: bindResources asks for every uniform again on the 63% of draws that share the previous draw's state

> **Rebuild (pass 328): obsolete, steps 1 to 3.** A recorded draw asks for nothing. No more trimming of `bindResources`.

Pass 48 (2026-12-04). This note is run-free. It uses the Dec 1 frame profiles
(`~/opentes3-work/logs/wg10-2-webgpu-sky/webgpu-*.cpuprofile` and `*.profile.json`'s `perf` counters), with wasm
names from `wgbeat10`'s `openmw.js.symbols`, and `wasm-build/webgpu/wgpu_scene.cpp` and
`osg/osg_wgpu_bridge.cpp`. Priority **P2** for BR1. WebGPU only.

## What we have now

| per frame | webgpu street | webgpu east-up |
|---|---|---|
| `Scene::Impl::bindResources`, self (ms) | 1.70 | 2.42 |
| bindResources, incl (ms) | 3.35 | 4.56 |
| of which `StateInputs::uniformsId` (the batched asks) | 0.58 | 0.77 |
| of which `StateInputs::builtin` | 0.42 | 0.62 |
| of which `StateInputs::texture` | 0.33 | 0.46 |
| `bindMs` (the bridge's own timer, street) | 4.25 | — |
| leaves / draws | 1,731 / 1,815 | — |
| **leaves under the previous leaf's StateGraph (`sameGraph`)** | **1,099 (63%)** | — |
| of which the same drawable again (`sameMesh`) | 125 | — |
| uniform lookups / found unchanged (`same`) / kept tokens (`kept`) | 57,518 / 43,970 / 48,688 | — |
| bind groups from the program memo (`bgMemo`) / texture groups from the memo (`texMemo`) | 1,821 / 1,811 | — |

- **Almost every draw already hits a memo:** the bind group, the texture group, and three quarters of the asks
  find the same token. That is the result of OT3-1023/1025/1029. What is left is the cost of *checking*: about
  32 asks per draw through `uniformsId`, the sparse-batch loop, `noteIdent` and `BlockSliceCache::find`, the
  dynamic-offset and key vectors, and the texture group's unit asks, done for every draw.
- **63% of leaves draw under the same StateGraph as the previous leaf** (the counter OT3-1029 round 9 added,
  `gSameGraphLeaves`). For those, `WgRenderLeaf::render` already skips `applyFast` (OSG applies nothing). Only
  the builtin matrices (model-view, MVP, normal) differ, and they go through the `direct` path
  (`drawBlocksDirect` = 1,726). Yet `bindResources` still asks for every other block's uniforms and every texture
  unit again, finds them unchanged, and binds the same groups.
- The profile cannot split the self time further: Chrome's `positionTicks` for wasm functions are all at line 1.
  The counters above are the attribution.

## The improvement

- **BR1 (P2): a same-state fast path in `bindResources`.**
  - When the draw's program is the previous draw's, the bridge says the leaf is under the same StateGraph with
    nothing applied in between (`!needApply`, no direct uniform `apply` since, the same texture generation
    `texGen` and `bindGroupEpoch`), and the frame's ring has not chained a new buffer, then:
    - keep every group's bind group and dynamic offsets from the previous draw;
    - redo only the `plan.matrices` block (the direct path) and its ring slice;
    - skip `uniformsId`, `builtin` and `texture` asks for the other blocks and the texture groups.
  - This is the same assumption OSG and the GL path already make: under the same StateGraph, GL re-sends no
    uniform either. A drawable that sets uniforms in its own `drawImplementation` (`RipplesSurface`,
    `CompositeMapRenderer`, post passes) goes through the bridge's direct `apply` and so clears the flag.
  - The miss accounting (`noteMiss`, `unusedDraws`, `flushTextureNotes`) must count the skipped draws as the full
    path would. Keep it per run: add the run's draw count once.
  - Expected: most of bindResources' work for 63% of draws. **About 1.5-2.5 ms a frame** of the 3.3-4.6 ms.
  - Effort: 2-3 days. The osg-bench block sum (`OMW_WGPU_BLOCK_SUM`, `gBlockSum`: what each draw's shaders read
    from each block, folded in draw order) is the parity check and must be bit-identical with and without BR1.
    Host tests beside `test/wg_keep_test.cpp`. Rebake: the engine (WebGPU build).
- **BR2 (P3): attribute the rest.** After BR1, if self time is still over 1 ms, add TEST_HOOKS counters for the
  sparse loop, `noteIdent`/`BlockSliceCache::find` and key building, or profile a build with
  `__attribute__((noinline))` on those parts, to find what is left.
- Note: `bindMs` (4.25 ms) is higher than the profile's inclusive time because it includes OT3-1023's sampled
  timers themselves (`perf-webgpu-draw-timers-in-production.md`, OT3-1503).

## Measurement plan

1. Add a counter for draws that took the fast path. On the Dec 1 street view it should be about `sameGraph`
   (1,099).
2. Do the frame-profile run before and after (`wasm-build/frame-profile.mjs`, WebGPU, the same views). Pass:
   bindResources incl drops by at least 1.2 ms, and frame p50 drops.
3. Check that `gBlockSum` matches bit for bit in osg-bench, and that s989 WebGPU visual parity is unchanged.

## Risks and costs

- Browser: none new. CPU-only, no new WebGPU features.
- Multiplayer: none (render only).
- Risk: a stale binding when something changes without the flag seeing it (a texture's version within a run, a
  uniform `set` from a callback during the draw). The guards above and the block-sum parity cover it. If in
  doubt, the fast path keeps texture groups on the full path (smaller gain, about half).
- Assets and licences: none. Engine rebake only.
- It is cost-saving, so it is on for every tier and raises no budget question (`perf-budget.md`).

## Implementation spec (pass 53, OT3-1514): BR1

Code read at `9df2b86a9`. Files: `wasm-build/webgpu/wgpu_scene.{hpp,cpp}`, `wasm-build/webgpu/osg/
osg_wgpu_bridge.cpp`, `wasm-build/webgpu/wg_perf.hpp`.
**Re-checked at `8e6edefa0` (pass 95).** No commit touched `wasm-build/webgpu/` except via OT3-1538's 82dc48752
(`leafUniform`, `osg_wgpu_bridge.cpp:284`, now honours OVERRIDE; line counts elsewhere unchanged). All refs hold:
`bindResources` :2978, direct branch :3038, callers :4402/:5021, `bindGroupEpoch` :779/:1108/:1139, `texGen` :783
(bumps now also :2046, :2151, :2172, :2187, :5280: all must invalidate `lastBind`, which the epoch compare already
does), `DrawInputs` `wgpu_scene.hpp:179`, `StateInputs` :970, `WgRenderLeaf::render` :4511 (`needApply` :4532-4563,
`gSameGraphLeaves` :4551), `passBatchingWanted` `wg_perf.hpp:445`, `gBlockSum` :1163, `passBatching` read
`wgpu_scene.cpp:3687`. New risk: OT3-1538 writes per-instance and OVERRIDE material uniforms from update/cull
callbacks. They land before the draw and live on distinct StateSets, so two leaves with the same StateGraph still
see the same values and the serial rule stays sound; fading actors simply break same-graph runs (fewer fast binds,
not wrong ones). Add s1545/s1546 on WebGPU with `wgfastbind=0` vs `1` to the parity check.
- `Scene::Impl::bindResources(const Program&, const DrawInputs&, WGPURenderPassEncoder, WGPUComputePassEncoder)`
  (`wgpu_scene.cpp:2978`) loops every group and block; the direct matrices path is the `plan.matrices &&
  inputs.drawMatrices(dm)` branch (~3038, counted `perf.drawBlocksDirect`). Callers: the draw path (~4402) and
  the compute path (~5021). Invalidation counters already exist: `bindGroupEpoch` (:779, bumped :1108, :1139) and
  `texGen` (:783, bumped :1724).
- The bridge's `StateInputs : DrawInputs` (`osg_wgpu_bridge.cpp:970`) answers the asks; `WgRenderLeaf::render`
  (~4511) computes `needApply` (false when `rg == prev_rg`) and counts `gSameGraphLeaves`.

**The change.**
1. `wgpu_scene.hpp`, `class DrawInputs` (:179): add `virtual bool sameStateAsPrevious() const { return false; }`.
2. Bridge: a global `std::uint64_t gStateSerial` bumped by every `applyFast`, every direct
   `PerContextProgram::apply` the bridge sees (the drawables that set uniforms in `drawImplementation`), every
   `refreshBuiltins` and every texture bind outside `applyFast`. `WgRenderLeaf::render` records
   `gSameStateDraw = !needApply && serialAtLastDraw == gStateSerial` before `_drawable->draw`; `StateInputs::
   sameStateAsPrevious()` returns it. The kept-draw path (`keepDraw`) never sets it.
3. `Scene::Impl`: `struct LastBind { const Program* prog; std::uint64_t epoch, texGen, ringChain; small_vector of
   (bind group, dynamic offsets) per group; bool valid; } lastBind;`. At the top of `bindResources`, if `rp` (not
   compute), `inputs.sameStateAsPrevious()`, `lastBind.valid`, `lastBind.prog == &prog`, epochs equal and the
   uniform ring did not chain a new buffer since: re-pack only the blocks with `plan.matrices` (same code as the
   direct branch, new ring slice), `setBindGroup` for the groups whose offsets changed (the matrices' group), keep
   the others bound (WebGPU keeps bind groups across draws in a pass), `++perf.fastBinds`, return. Else the full
   path, then store `lastBind`. Invalidate `lastBind` at pass begin/end and on any `setPipeline` to another
   program.
4. Miss accounting: `noteMiss`/`unusedDraws`/`flushTextureNotes` must count the skipped draws; add the fast
   draw count to the per-run totals once (as the note says) so the `[gpu] perf` line is unchanged in meaning.
5. Rollback switch: `?wgfastbind=0` / `globalThis.__omwWgpuFastBind = false`, read once in `beginFrame` the way
   `passBatching` is (`wgpu_scene.cpp:3676`, `wg_perf.hpp:445 passBatchingWanted`); a `fastBindWanted(url,flag)`
   helper beside it, unit-tested in `wasm-build/webgpu/test/wg_perf_test.cpp`.

**Parity check.** osg-bench (`wasm-build/webgpu/tools/osg-bench`, built with `CXXX=-DOMW_WGPU_BLOCK_SUM`):
`gBlockSum` (`wg_perf.hpp:1163`) **bit-identical** with `__omwWgpuFastBind` true and false over the same frame
capture. Host test beside `test/wg_keep_test.cpp`: a fake `DrawInputs` sequence with same-state runs, a texture
change mid-run, a ring chain mid-run. Browser: s989 WebGPU image diff max 0 against `wgfastbind=0`.

**Measurement.** `fastBinds` per frame should be ~`gSameGraphLeaves` (~1,100 on the street view).
`frame-profile.mjs` WebGPU, Dec 1 views: bindResources incl down >= 1.2 ms (from 3.35/4.56), frame p50 down.
Budget: cost-saving, on for every tier.

**Risks.** A uniform or texture changed by a callback with no serial bump: guarded by the serial and the
block-sum; if in doubt keep texture groups on the full path (about half the gain). Effort 2-3 days. Engine
rebake (WebGPU build).

## Ready-to-apply diff (pass 101, OT3-1514)

Pass 101 (2026-12-04), run-free. A real `diff -u` of edited copies of `wasm-build/webgpu` at `c088f3044` (7 files,
+420 lines, nothing removed but the moved block-sum tail). Not applied: notes only.

**Verified.**
- `git apply --check` is clean on a `git archive c088f3044 wasm-build/webgpu` copy and on the worktree; the applied
  tree is byte-identical to the edited copies.
- `test/wg_perf_test.cpp` with the suite's own flags (`c++ -std=c++17 -O1 -Wall -Wextra -Werror` plus the ASan/UBSan
  set `webgpu-logic.test.ts` uses): **31924 checks, 0 failed** (the new `fastBind()` test and the perf line's three
  new fields). Every other `test/*_test.cpp` that builds from a `wasm-build/` copy still passes (wg_keep 347,
  wg_leaf 1703243, wg_uniforms 252632, ...; `scene_logic_test` hits the same UBSan error on the clean copy, and
  `sun_query_grid_test` needs `openmw/`: neither is touched).
- **Syntax-checked, not built:** `wgpu_scene.cpp` (with and without `-DOMW_WGPU_BLOCK_SUM`) and `wg_glquiet.cpp`
  with host g++ against the emdawnwebgpu headers and a stub `emscripten.h`; `osg/osg_wgpu_bridge.cpp` with
  `-std=c++20` against `deps/wasm64/include`, `openmw/` and the GLES headers. No new warning, no error. The first
  real build is the WebGPU bake.
- **With WT1 (OT3-1503, pass 100):** WT1 first, then this one with `patch -p1`: every hunk lands (offsets, fuzz <= 2)
  except the `main()` hunk of `wg_perf_test.cpp`, where both add a call: add `fastBind();` after
  `drawTimersOff();`. The stacked test compiles and passes (34883 checks, 0 failed); `wgpu_scene.cpp` syntax-checks.

**What it does (how it differs from the pass 53 spec).**
- *Bridge gate, no new serial.* `wg_glquiet.hpp` already has `gUniformApplies` (every swallowed non-builtin
  `glUniform*`: a `drawImplementation` that sets a uniform moves it). The diff adds `gTextureBinds` (every
  `glBindTexture`, `wg_glquiet.cpp`). `WgRenderLeaf::render` arms `SameStateGate` (wg_perf.hpp) when: `!needApply`
  (same StateGraph, no owed apply), the previous leaf is `gLastDrawnLeaf` (it drew in full; a kept leaf or OSG's own
  leaf clears it), and the projection is the same (pointer or value). `StateInputs::sameStateAsPrevious()` holds only
  while both counters still match, so it is checked at the scene's ask, after anything the drawable did.
- *Scene record per block, not per group.* Group 0 holds the material block, `OmwDrawUniforms` (binding 2), the
  light list (3) and the frame block (4) together, so re-binding whole groups would save little. `LastBind`
  (wg_perf.hpp, host-tested) keeps, from the last full bind of the scene pass: per block whether its slice can be
  bound again, and which slice; per texture group the kept `TextureBindMemo` bind group and its notes. A block is
  reusable unless it is the matrices block (`plan.matrices` / `direct`), an answer came back without a token
  (`untokened`: a builtin asked again every draw), or its unfound asks are not tracked yet. The record holds only for
  the same program, pass, `frameSerial`, `bindGroupEpoch` and `texGen` (committed at the end, after the lookups
  moved them). `purgeReleasedViews()` runs before the compare. It is invalidated at both `BeginRenderPass` sites and
  at the top of `drawKept`.
- *The fast draw.* It does the same group loop. A recorded texture group binds the kept group and replays its notes,
  as a memo hit does. A reusable block replays the misses of its unfound asks exactly as `member()` counts them, adds
  `foundCount` to `uniformsSame`, and binds the recorded slice through the new `bindSlice` lambda (the old tail: the
  osg-bench block sum, then the dynamic offset and ring buffer). Every other block, and every group that was not
  recorded, takes the normal code. The group's bind group is still found by `bindGroupFor`'s memo, and every bind
  goes through `encState.bindGroup`, so a group that is already bound is skipped as before.
- *Accounting.* The unused-name count (`unusedDraws`) runs before the skip, so it is unchanged. Misses are the
  same per frame. `lookups=` drops by the skipped asks, which is the saving. The perf line gains `fastBinds=`,
  `fastBlocks=` and `fastGroups=` at the end. The ring chaining a buffer does not matter: a recorded slice stays
  valid for its frame.
- *Off switch:* `?wgfastbind=0` or `globalThis.__omwWgpuFastBind = false` (`fastBindWanted`, the
  `passBatchingWanted` rule: URL wins, on by default). It is read once in `beginFrame` and printed once
  (`[gpu] same-state bind fast path: on|off`).
- A draw that is recording a kept draw, a compute pass, and draws with any other `DrawInputs` (GUI, post) take the
  full path.

**Proof still owed (the bake).** osg-bench `gBlockSum` and `gNamedSum` bit-identical with `__omwWgpuFastBind`
true and false. `fastBinds` per frame should be about `sameGraph` minus the leaves after kept ones. s989 WebGPU
image diff max 0 against `?wgfastbind=0`, and s1545/s1546 on WebGPU likewise. Then frame-profile (bindResources incl
down by at least 1.2 ms).

**Residual risk.** A drawable could change OSG state that the bridge reads without a `glUniform*` or a
`glBindTexture` (for example a uniform set while loud, which `silence`/`restore` already bump, or a texture image
changed without a bind). Two consecutive leaves could also have something else drawn between them through another
`DrawInputs` with the same program. The osg-bench sum is the check for both.

```diff
diff -u a/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp b/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp
--- a/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp
+++ b/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp
@@ -966,6 +966,10 @@
     // GLExtensions now (gQuietExtensions, below).
     bool hiddenGlQuietNow();
 
+    // OT3-1514 (BR1): armed by the WebGPU leaf for the draw it hands the drawable (WgRenderLeaf::render),
+    // read by StateInputs::sameStateAsPrevious at the scene's ask.
+    omw::wg::perf::SameStateGate gSameState;
+
     // ---- uniforms --------------------------------------------------------------------------------
     class StateInputs : public DrawInputs
     {
@@ -1011,6 +1015,10 @@
 
         // OT3-1029 (round 8): the per-draw matrices' block (OmwDrawUniforms) without a batch: the same
         // values builtin() answers for the three (a subclass with values of its own asks them).
+        bool sameStateAsPrevious() const override
+        {
+            return gSameState.holds(omw::wg::glquiet::gUniformApplies, omw::wg::glquiet::gTextureBinds);
+        }
         bool drawMatrices(DrawMatrices& out) const override
         {
             if (mSpecial)
@@ -4387,6 +4395,9 @@
     // nothing (OSG's State only diffs what it last applied against its stacks, so the next leaf drawn in
     // full applies its own StateSet even under the same StateGraph, and everything is as if each had).
     bool gOwedApply = false;
+    // OT3-1514 (BR1): the last leaf that drew in full (null after a kept leaf or OSG's own leaf): a leaf
+    // whose previous leaf is this one is drawn right after it, with the groups it bound still bound.
+    const osgUtil::RenderLeaf* gLastDrawnLeaf = nullptr;
     // The leaf's draw kept from its record, when the record holds (wg_keep.hpp check, then the scene's
     // side: Scene::drawKept). Asks for a record to be made by the full draw otherwise (gKeepAsk).
     bool keepDraw(osg::RenderInfo& info, FastState& state, osgUtil::RenderLeaf& leaf)
@@ -4513,6 +4524,7 @@
             osg::State& state = *renderInfo.getState();
             if (!fastLeafNow())
             {
+                gLastDrawnLeaf = nullptr; // OT3-1514
                 if (gBuiltinsStale.takeStale())
                     static_cast<FastState&>(state).refreshBuiltins();
                 // OT3-1029 (round 11): OSG's leaf applies nothing under the previous leaf's StateGraph; when
@@ -4556,6 +4568,7 @@
             if (keepDraw(renderInfo, fast, *this))
             {
                 gOwedApply = needApply;
+                gLastDrawnLeaf = nullptr; // OT3-1514: the scene bound the record's groups
                 if (_dynamic)
                     state.decrementDynamicObjectCount();
                 return;
@@ -4563,7 +4576,17 @@
             if (needApply)
                 fast.applyFast(_parent->getStateSet());
             gOwedApply = false;
+            // OT3-1514 (BR1): nothing applied under the previous leaf's StateGraph (needApply covers an owed
+            // apply), the previous leaf drew in full just before, and the same projection (a builtin with a
+            // token: a reused block holds it): the scene may bind the previous draw's groups again.
+            const bool sameProjection = previous
+                && (previous->_projection == _projection
+                    || (previous->_projection.valid() && _projection.valid() && *previous->_projection == *_projection));
+            gSameState.arm(!needApply && previous && previous == gLastDrawnLeaf && sameProjection,
+                omw::wg::glquiet::gUniformApplies, omw::wg::glquiet::gTextureBinds);
             _drawable->draw(renderInfo);
+            gSameState.disarm();
+            gLastDrawnLeaf = this;
             gKeepAsk = KeepAsk();
             if (_dynamic)
                 state.decrementDynamicObjectCount();
diff -u a/wasm-build/webgpu/test/wg_perf_test.cpp b/wasm-build/webgpu/test/wg_perf_test.cpp
--- a/wasm-build/webgpu/test/wg_perf_test.cpp
+++ b/wasm-build/webgpu/test/wg_perf_test.cpp
@@ -184,6 +184,9 @@
     f.keptDraws = 2300; // OT3-1029 (round 11): draws kept from an earlier frame
     f.keptRefused = 10; // kept draws the scene refused (drawn in full)
     f.keepRecords = 40; // records made by full draws
+    f.fastBinds = 1100; // OT3-1514 (BR1): draws bound by the same-state fast path
+    f.fastBindBlocks = 3300; // and the blocks and texture groups bound again without an ask
+    f.fastBindGroups = 1000;
     f.keepMisses[1] = 100; // leaves without a record (not a miss: not in keepMiss=)
     f.keepMisses[3] = 20; // records whose geometry moved (animated)
     w.add(f);
@@ -210,7 +213,7 @@
     const char* tail = "batched=13500.0 arena=1400.0 gatherMs=9.00 bindMs=6.50 replayMs=1.25 timed=350.0 bgMemo=2600.0 "
                        "same=30000.0 kept=24000.0 leaves=2700.0 texMemo=2650.0 sparse=2900.0 applied=9000.0 direct=2700.0 "
                        "records=2600.0 slices=2850.0 sameGraph=160.0 sameMesh=30.0 keptDraws=2300.0 keepMiss=30.0 "
-                       "keepRecords=40.0";
+                       "keepRecords=40.0 fastBinds=1100.0 fastBlocks=3300.0 fastGroups=1000.0";
     CHECK(line.rfind(tail) == line.size() - std::strlen(tail));
     // OT3-1029 (round 11): the misses by verdict (wg_keep.hpp: 1 none, 3 geometry; 8 the scene's refusals)
     CHECK_NEAR(w.keepMissesAvg(), 30.0, 1e-9);
@@ -846,6 +849,120 @@
     }
 }
 
+// OT3-1514 (BR1): bindResources' same-state fast path. The setting (on by default, ?wgfastbind=0 or
+// __omwWgpuFastBind === false turn it off, the URL wins); the bridge's gate (armed by the leaf, broken by
+// any non-builtin uniform apply or texture bind before the scene asks); and the scene's record of the last
+// full bind: held only for the same program, pass, frame, bind group epoch and texture generation, only
+// once committed, and per block only for a slice that may be bound again (not the per-draw matrices).
+static void fastBind()
+{
+    CHECK(fastBindWanted(-1, -1));
+    CHECK(!fastBindWanted(0, -1));
+    CHECK(!fastBindWanted(0, 1));
+    CHECK(fastBindWanted(1, 0));
+    CHECK(!fastBindWanted(-1, 0));
+    CHECK(fastBindWanted(-1, 1));
+
+    // The gate: a leaf under the previous leaf's state arms it at the counters it saw.
+    SameStateGate gate;
+    CHECK(!gate.holds(0, 0)); // never armed
+    gate.arm(true, 10, 4);
+    CHECK(gate.holds(10, 4));
+    CHECK(!gate.holds(11, 4)); // a drawImplementation applied a uniform (RipplesSurface, post passes)
+    CHECK(!gate.holds(10, 5)); // or bound a texture (the composite map renderer)
+    gate.disarm(); // the leaf's draw is over
+    CHECK(!gate.holds(10, 4));
+    gate.arm(false, 10, 4); // another StateGraph, an apply owed, a kept previous leaf, another projection
+    CHECK(!gate.holds(10, 4));
+
+    // The scene's record: three groups as an objects draw has them. Group 0 the uniform blocks (the
+    // material at binding 0, the per-draw matrices at 2, the light list at 3, the frame block at 4),
+    // group 1 the textures, group 2 a block-and-texture group resolved the slow way (never kept).
+    LastBind lb;
+    int progA = 0, progB = 0, passA = 0, passB = 0, bg = 0;
+    const LastBind::Key key{ &progA, &passA, 7, 3, 5 };
+    CHECK(!lb.matches(key)); // nothing committed yet
+    lb.begin(3);
+    lb.block(0, 0, true, 0, 256);
+    lb.block(0, 1, false, 0, 512); // the matrices: asked every draw
+    lb.block(0, 2, true, 1, 0);
+    lb.block(0, 3, true, 1, 1024);
+    const std::vector<std::uint64_t> notes = { (std::uint64_t(2) << 32) | 77 };
+    lb.textures(1, &bg, notes);
+    CHECK(!lb.matches(key)); // a full bind in progress (or one that failed: no commit)
+    CHECK(lb.reusableBlock(0, 0) == nullptr);
+    lb.commit(key);
+    CHECK(lb.matches(key));
+    const LastBind::Block* b0 = lb.reusableBlock(0, 0);
+    CHECK(b0 && b0->chunk == 0 && b0->offset == 256);
+    CHECK(lb.reusableBlock(0, 1) == nullptr);
+    const LastBind::Block* b3 = lb.reusableBlock(0, 3);
+    CHECK(b3 && b3->chunk == 1 && b3->offset == 1024);
+    CHECK(lb.reusableBlock(0, 4) == nullptr); // never recorded
+    CHECK(lb.reusableBlock(2, 0) == nullptr);
+    CHECK(lb.reusableBlock(9, 0) == nullptr);
+    const LastBind::Group* tg = lb.textureGroup(1);
+    CHECK(tg && tg->bindGroup == &bg && tg->notes == notes);
+    CHECK(lb.textureGroup(0) == nullptr);
+    CHECK(lb.textureGroup(2) == nullptr);
+    CHECK(lb.textureGroup(3) == nullptr);
+
+    // Anything else in the key: the full path.
+    CHECK(!lb.matches(LastBind::Key{ &progB, &passA, 7, 3, 5 })); // another program
+    CHECK(!lb.matches(LastBind::Key{ &progA, &passB, 7, 3, 5 })); // another pass
+    CHECK(!lb.matches(LastBind::Key{ &progA, &passA, 8, 3, 5 })); // the next frame (its ring slices are gone)
+    CHECK(!lb.matches(LastBind::Key{ &progA, &passA, 7, 4, 5 })); // a bind group released
+    CHECK(!lb.matches(LastBind::Key{ &progA, &passA, 7, 3, 6 })); // a texture source binds as another view
+
+    // A kept draw bound its record's groups: invalid until the next full bind commits.
+    lb.invalidate();
+    CHECK(!lb.matches(key));
+    CHECK(lb.reusableBlock(0, 0) == nullptr && lb.textureGroup(1) == nullptr);
+
+    // The next full bind starts clean: nothing of the previous one is kept (a group without textures now,
+    // a block not reusable now), and a texture group without a bind group is never kept.
+    lb.begin(2);
+    lb.block(0, 0, false, 0, 0);
+    lb.textures(1, nullptr, {});
+    lb.commit(key);
+    CHECK(lb.matches(key));
+    CHECK(lb.reusableBlock(0, 0) == nullptr);
+    CHECK(lb.reusableBlock(0, 2) == nullptr);
+    CHECK(lb.textureGroup(1) == nullptr);
+    CHECK(lb.textureGroup(2) == nullptr); // two groups now
+    lb.block(5, 0, true, 0, 0); // out of range: ignored
+    lb.textures(5, &bg, notes);
+    CHECK(lb.reusableBlock(5, 0) == nullptr && lb.textureGroup(5) == nullptr);
+
+    // A same-state run as the scene sees it: one full bind, then draws that reuse it while the key holds
+    // and the gate holds; a uniform apply mid-run sends that draw (and the record) through the full path.
+    lb.begin(1);
+    lb.block(0, 0, true, 0, 64);
+    lb.block(0, 1, false, 0, 128);
+    lb.commit(key);
+    std::uint64_t uniformApplies = 100, fast = 0, full = 0;
+    for (int draw = 0; draw < 10; ++draw)
+    {
+        if (draw == 6)
+            ++uniformApplies; // a drawable set a uniform in its drawImplementation
+        gate.arm(true, draw == 6 ? uniformApplies - 1 : uniformApplies, 0);
+        if (gate.holds(uniformApplies, 0) && lb.matches(key))
+            ++fast;
+        else
+        {
+            ++full;
+            lb.begin(1);
+            lb.block(0, 0, true, 0, 64 + 256 * std::uint64_t(draw));
+            lb.block(0, 1, false, 0, 0);
+            lb.commit(key);
+        }
+        gate.disarm();
+    }
+    CHECK(fast == 9 && full == 1);
+    const LastBind::Block* after = lb.reusableBlock(0, 0);
+    CHECK(after && after->offset == 64 + 256 * 6); // the slice the full bind of draw 6 wrote
+}
+
 int main()
 {
     textureBindMemo();
@@ -864,5 +981,6 @@
     blockReuse();
     blockSlices();
     drawTimes();
+    fastBind();
     return CHECK_DONE();
 }
diff -u a/wasm-build/webgpu/wg_glquiet.cpp b/wasm-build/webgpu/wg_glquiet.cpp
--- a/wasm-build/webgpu/wg_glquiet.cpp
+++ b/wasm-build/webgpu/wg_glquiet.cpp
@@ -312,6 +312,7 @@
 {
     void glBindTexture(GLenum target, GLuint texture)
     {
+        ++omw::wg::glquiet::gTextureBinds; // OT3-1514 (BR1): breaks a same-state run
         if (gBinds.bindTexture(static_cast<int>(target), texture))
         {
             ++omw::wg::glquiet::gSkippedStateCalls;
diff -u a/wasm-build/webgpu/wg_glquiet.hpp b/wasm-build/webgpu/wg_glquiet.hpp
--- a/wasm-build/webgpu/wg_glquiet.hpp
+++ b/wasm-build/webgpu/wg_glquiet.hpp
@@ -523,6 +523,10 @@
     // (glUniform1f, ...) always counts. silence() and restore() move it too: nothing is counted
     // while loud, so no answer kept from before may be trusted after.
     inline std::uint64_t gUniformApplies = 0;
+    // OT3-1514 (BR1): every glBindTexture call (wg_glquiet.cpp), deferred or not: while it and
+    // gUniformApplies stand still, a draw under the previous leaf's StateGraph sees the previous draw's
+    // textures and uniforms (wg_perf.hpp SameStateGate).
+    inline std::uint64_t gTextureBinds = 0;
     inline const void* gBuiltinUniformData[4] = {};
 
     inline bool builtinUniformData(const void* p)
diff -u a/wasm-build/webgpu/wg_perf.hpp b/wasm-build/webgpu/wg_perf.hpp
--- a/wasm-build/webgpu/wg_perf.hpp
+++ b/wasm-build/webgpu/wg_perf.hpp
@@ -451,6 +451,132 @@
         return true;
     }
 
+    // ---- OT3-1514 (BR1): bindResources' same-state fast path -----------------------------------------
+    // The setting, as passBatchingWanted: `url` the `wgfastbind=0|1` query parameter (-1 absent), `flag`
+    // globalThis.__omwWgpuFastBind (1 true, 0 false, -1 unset); the URL wins; on by default. Off, every
+    // draw asks every uniform and texture unit again (the path before BR1).
+    inline bool fastBindWanted(int url, int flag)
+    {
+        return passBatchingWanted(url, flag);
+    }
+
+    // The bridge's side: whether the draw in progress is under the state the previous draw left. The leaf
+    // arms it when it is under the previous leaf's StateGraph with nothing applied (OSG's leaf applies
+    // nothing either), the previous leaf drew in full (not kept: a kept draw bound its record's groups),
+    // and the projection is the same; then it holds at the scene's ask only while no non-builtin uniform
+    // was applied (wg_glquiet.hpp gUniformApplies: a drawImplementation that sets uniforms itself moves it)
+    // and no texture was bound (gTextureBinds: a drawable that binds or uploads a texture itself) since.
+    struct SameStateGate
+    {
+        bool armed = false;
+        std::uint64_t uniforms = 0;
+        std::uint64_t textures = 0;
+        void arm(bool sameState, std::uint64_t uniformApplies, std::uint64_t textureBinds)
+        {
+            armed = sameState;
+            uniforms = uniformApplies;
+            textures = textureBinds;
+        }
+        void disarm() { armed = false; }
+        bool holds(std::uint64_t uniformApplies, std::uint64_t textureBinds) const
+        {
+            return armed && uniformApplies == uniforms && textureBinds == textures;
+        }
+    };
+
+    // The scene's side: what the last full bindResources of a render pass bound, so the next draw of the
+    // same program under the same state (SameStateGate) binds it again without asking anything but the
+    // per-draw matrices: per group, a texture group's kept bind group with its miss notes (as a
+    // TextureBindMemo hit replays them), and per uniform block whether its slice may be bound again (no
+    // answer without a token: those are asked every draw, the builtin matrices) and which slice. Valid only
+    // for the program, pass, frame, bind group epoch and texture generation it was committed with.
+    class LastBind
+    {
+    public:
+        struct Key
+        {
+            const void* program = nullptr;
+            const void* pass = nullptr;
+            std::uint64_t frame = 0;
+            std::uint64_t bindGroupEpoch = 0;
+            std::uint64_t texGen = 0;
+            bool operator==(const Key& o) const
+            {
+                return program == o.program && pass == o.pass && frame == o.frame && bindGroupEpoch == o.bindGroupEpoch
+                    && texGen == o.texGen;
+            }
+        };
+        struct Block
+        {
+            bool reusable = false;
+            std::uint32_t chunk = 0;
+            std::uint64_t offset = 0;
+        };
+        struct Group
+        {
+            bool textureKept = false;
+            const void* bindGroup = nullptr;
+            std::vector<std::uint64_t> notes;
+            std::vector<Block> blocks;
+        };
+
+        // A full bind starts: nothing holds until commit().
+        void begin(std::size_t groups)
+        {
+            mValid = false;
+            mGroups.resize(groups);
+            for (Group& g : mGroups)
+            {
+                g.textureKept = false;
+                g.bindGroup = nullptr;
+                g.notes.clear();
+                g.blocks.clear();
+            }
+        }
+        void block(std::size_t g, std::size_t bi, bool reusable, std::uint32_t chunk, std::uint64_t offset)
+        {
+            if (g >= mGroups.size())
+                return;
+            std::vector<Block>& blocks = mGroups[g].blocks;
+            if (blocks.size() <= bi)
+                blocks.resize(bi + 1);
+            blocks[bi] = Block{ reusable, chunk, offset };
+        }
+        void textures(std::size_t g, const void* bindGroup, const std::vector<std::uint64_t>& notes)
+        {
+            if (g >= mGroups.size())
+                return;
+            Group& group = mGroups[g];
+            group.textureKept = bindGroup != nullptr;
+            group.bindGroup = bindGroup;
+            group.notes = notes;
+        }
+        void commit(const Key& key)
+        {
+            mKey = key;
+            mValid = true;
+        }
+        void invalidate() { mValid = false; }
+        bool matches(const Key& key) const { return mValid && mKey == key; }
+        // Null unless the committed bind holds group g's texture bind group / block bi's slice again.
+        const Group* textureGroup(std::size_t g) const
+        {
+            return mValid && g < mGroups.size() && mGroups[g].textureKept ? &mGroups[g] : nullptr;
+        }
+        const Block* reusableBlock(std::size_t g, std::size_t bi) const
+        {
+            if (!mValid || g >= mGroups.size() || bi >= mGroups[g].blocks.size())
+                return nullptr;
+            const Block& b = mGroups[g].blocks[bi];
+            return b.reusable ? &b : nullptr;
+        }
+
+    private:
+        Key mKey;
+        bool mValid = false;
+        std::vector<Group> mGroups;
+    };
+
     // ---- the per-frame breakdown ---------------------------------------------------------------------
     struct FramePerf
     {
@@ -541,6 +667,11 @@
         std::uint64_t keptRefused = 0;
         std::uint64_t keepRecords = 0;
         std::array<std::uint64_t, 8> keepMisses{};
+        // OT3-1514 (BR1): draws bound by the same-state fast path (LastBind), and the uniform blocks and
+        // texture groups it bound again without an ask.
+        std::uint64_t fastBinds = 0;
+        std::uint64_t fastBindBlocks = 0;
+        std::uint64_t fastBindGroups = 0;
     };
 
     // ---- OT3-1023: which draws are timed --------------------------------------------------------------
@@ -654,6 +785,9 @@
             mSum.keptDraws += f.keptDraws;
             mSum.keptRefused += f.keptRefused;
             mSum.keepRecords += f.keepRecords;
+            mSum.fastBinds += f.fastBinds;
+            mSum.fastBindBlocks += f.fastBindBlocks;
+            mSum.fastBindGroups += f.fastBindGroups;
             for (std::size_t i = 0; i < f.keepMisses.size(); ++i)
                 mSum.keepMisses[i] += f.keepMisses[i];
             if (f.frameMs > mMaxFrameMs)
@@ -700,7 +834,8 @@
                 "encoder=%.1f skipped=%.1f geometryUploads=%.2f opaqueDepth=%.2f glSkipped=%.1f osgFinds=%.1f "
                 "plans=%.1f keyMemo=%.1f replays=%.1f batched=%.1f arena=%.1f gatherMs=%.2f bindMs=%.2f replayMs=%.2f "
                 "timed=%.1f bgMemo=%.1f same=%.1f kept=%.1f leaves=%.1f texMemo=%.1f sparse=%.1f applied=%.1f direct=%.1f records=%.1f "
-                "slices=%.1f sameGraph=%.1f sameMesh=%.1f keptDraws=%.1f keepMiss=%.1f keepRecords=%.1f",
+                "slices=%.1f sameGraph=%.1f sameMesh=%.1f keptDraws=%.1f keepMiss=%.1f keepRecords=%.1f "
+                "fastBinds=%.1f fastBlocks=%.1f fastGroups=%.1f",
                 static_cast<unsigned long long>(frameNumber), static_cast<unsigned long long>(mFrames),
                 mStart < 0 ? 0.0 : (nowMs - mStart) / 1000.0, avg(&FramePerf::draws), avg(&FramePerf::primitives),
                 avgMs(&FramePerf::drawMs), avgMs(&FramePerf::frameMs), mMaxFrameMs, avgMs(&FramePerf::submitMs),
@@ -717,7 +852,8 @@
                 avg(&FramePerf::uniformsKept), avg(&FramePerf::fastLeaves), avg(&FramePerf::textureGroupMemo),
                 avg(&FramePerf::uniformBatchesSparse), avg(&FramePerf::appliedAnswers), avg(&FramePerf::drawBlocksDirect),
                 avg(&FramePerf::drawRecords), avg(&FramePerf::uniformSlices), avg(&FramePerf::sameGraphLeaves),
-                avg(&FramePerf::sameMeshLeaves), avg(&FramePerf::keptDraws), keepMissesAvg(), avg(&FramePerf::keepRecords));
+                avg(&FramePerf::sameMeshLeaves), avg(&FramePerf::keptDraws), keepMissesAvg(), avg(&FramePerf::keepRecords),
+                avg(&FramePerf::fastBinds), avg(&FramePerf::fastBindBlocks), avg(&FramePerf::fastBindGroups));
             return buf;
         }
 
diff -u a/wasm-build/webgpu/wgpu_scene.cpp b/wasm-build/webgpu/wgpu_scene.cpp
--- a/wasm-build/webgpu/wgpu_scene.cpp
+++ b/wasm-build/webgpu/wgpu_scene.cpp
@@ -769,6 +769,10 @@
         // replay), 1 on.
         omw::wg::perf::PassCommands passCmds;
         int passBatching = -1;
+        // OT3-1514 (BR1): bindResources' same-state fast path: -1 not read yet (beginFrame), 0 off
+        // (?wgfastbind=0, __omwWgpuFastBind = false), 1 on; and what the last full bind of the scene pass bound.
+        int fastBind = -1;
+        omw::wg::perf::LastBind lastBind;
         // OT3-983: views of textures released since the last bind: bind groups naming them are
         // purged once before the next lookup (a texture's release no longer drops every bind group).
         std::unordered_set<std::uintptr_t> releasedViews;
@@ -2978,6 +2982,21 @@
         bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,
             WGPUComputePassEncoder cp)
         {
+            // OT3-1514 (BR1): under the state the previous draw left (the bridge says so) with the program the
+            // last full bind of this pass bound, at the same frame, bind group epoch and texture generation
+            // (views released since are purged first: that moves the epoch), the blocks and texture groups
+            // that full bind recorded as reusable are bound again without an ask; the rest (the per-draw
+            // matrices, any answer without a token, groups resolved the slow way) as always. A draw being
+            // recorded for a later frame takes the full path. Otherwise a full bind is recorded for the next.
+            bool fast = false;
+            if (rp && fastBind == 1 && !recording && inputs.sameStateAsPrevious())
+            {
+                purgeReleasedViews();
+                fast = lastBind.matches(omw::wg::perf::LastBind::Key{ &prog, rp, frameSerial, bindGroupEpoch, texGen });
+            }
+            const bool capture = rp && !fast;
+            if (capture)
+                lastBind.begin(prog.groups.size());
             for (std::uint32_t g = 0; g < prog.groups.size(); ++g)
             {
                 const BindGroupLayoutInfo& info = prog.groups[g];
@@ -2988,6 +3007,54 @@
                 dynamicOffsets.clear();
                 key.clear();
                 key.push_back(reinterpret_cast<std::uintptr_t>(info.layout));
+                // OT3-1514 (BR1): a texture group the last full bind found kept (TextureBindMemo) is bound
+                // again as that hit was, its notes replayed as a hit replays them.
+                if (fast)
+                    if (const omw::wg::perf::LastBind::Group* lg = lastBind.textureGroup(g))
+                    {
+                        Program::TextureGroupPlan& t = prog.texturePlan(g);
+                        if (!(t.pendingDraws && t.pendingNotes == lg->notes))
+                        {
+                            flushTextureNotes(t);
+                            t.pendingNotes = lg->notes;
+                        }
+                        if (!lg->notes.empty() && t.pendingDraws++ == 0 && !t.queued)
+                        {
+                            t.queued = true;
+                            notedGroups.emplace_back(&prog, g);
+                        }
+                        ++perf.textureGroupMemo;
+                        ++perf.fastBindGroups;
+                        WGPUBindGroup kept = static_cast<WGPUBindGroup>(const_cast<void*>(lg->bindGroup));
+                        if (encState.bindGroup(g, kept, nullptr, 0))
+                            passSetBindGroup(g, kept, 0, nullptr);
+                        continue;
+                    }
+                // A block's slice bound: its dynamic offset and ring buffer in the group's key.
+                auto bindSlice = [&](std::size_t bi, const ReflectedBlock& b, BlockPlan& plan, std::uint32_t chunk,
+                                     std::uint64_t offset) {
+#ifdef OMW_WGPU_BLOCK_SUM
+                    // OT3-1029 (round 9), osg-bench only: what each draw's shaders read from each block (the
+                    // bytes at its bound slice), folded in draw order: the same for two builds that bind the
+                    // same contents, wherever the slices are.
+                    omw::wg::perf::gBlockSum = (omw::wg::perf::gBlockSum ^ (std::uint64_t(g) << 56 | std::uint64_t(bi) << 48))
+                            * 0x100000001b3ull
+                        ^ omw::wg::perf::wordHash(uniformRing.mirrors[chunk].data() + offset, b.size);
+                    if (omw::wg::perf::gBlockSumLog)
+                        std::fprintf(omw::wg::perf::gBlockSumLog, "F %u %zu %016llx\n", g, bi,
+                            (unsigned long long)omw::wg::perf::wordHash(uniformRing.mirrors[chunk].data() + offset, b.size));
+                    for (const BlockPlan::Member& mem : plan.members) // round 12: by name
+                        omw::wg::perf::namedMember(mem.m->reflection.uniforms[mem.ui].name,
+                            uniformRing.mirrors[chunk].data() + offset + mem.layout.offset, mem.layout.extent);
+#else
+                    (void)bi;
+                    (void)b;
+                    (void)plan;
+#endif
+                    WGPUBuffer ringBuffer = uniformRing.buffers[chunk];
+                    dynamicOffsets.push_back(static_cast<std::uint32_t>(offset));
+                    key.push_back(reinterpret_cast<std::uintptr_t>(ringBuffer));
+                };
 
                 for (std::size_t bi = 0; bi < info.blocks.size(); ++bi)
                 {
@@ -3025,6 +3092,26 @@
                     }
                     if (!plan.unusedLive.empty() && plan.unusedDraws++ == 0)
                         unusedPlans.push_back(&plan);
+                    // OT3-1514 (BR1): the slice the last full bind bound for this block, again: its asks would
+                    // all find their last write's token (nothing applied since). The unfound ones are counted
+                    // as member() counts them, so the misses per frame are the full path's.
+                    if (fast)
+                        if (const omw::wg::perf::LastBind::Block* lb = lastBind.reusableBlock(g, bi))
+                        {
+                            for (const std::uint32_t k : plan.unfound)
+                            {
+                                const BlockPlan::Member& mem = plan.members[plan.asked[k]];
+                                if (prog.wasSet(mem.id))
+                                    continue;
+                                if (const std::uint8_t seen = mem.m->uniformLogged[mem.ui])
+                                    noteMiss(false, static_cast<MissKind>(seen - 1), mem.id);
+                            }
+                            perf.uniformsSame += plan.foundCount;
+                            ++perf.uniformBlocks;
+                            ++perf.fastBindBlocks;
+                            bindSlice(bi, b, plan, lb->chunk, lb->offset);
+                            continue;
+                        }
                     // OT3-983: every uniform by the scene's name id: the bridge resolves a name once,
                     // not per draw. OT3-1025: the block's asks in one call.
                     const std::size_t asked = plan.asked.size();
@@ -3056,10 +3143,13 @@
                     // One ask of the batch: kept (its last write's token), written, or not found (the
                     // program's last value kept, its miss counted).
                     std::uint64_t same = 0, written = 0;
+                    bool untokened = false; // OT3-1514: an answer every draw asks again (a builtin matrix)
                     auto member = [&](std::size_t k, bool missesToo) {
                         BlockPlan::Member& mem = plan.members[plan.asked[k]];
                         const UniformValue& v = plan.answers[k];
                         const bool found = plan.found[k];
+                        if (found && v.token == 0)
+                            untokened = true;
                         // OT3-1025: the values of the member's last write (its token): its bytes are
                         // already in the mirror, nothing to compare (and it was marked set then).
                         if (found && omw::wg::uniforms::sameToken(mem.token, v.token))
@@ -3221,25 +3311,13 @@
                             blockSlices.keep(plan.layoutId, plan.identHash, plan.idents.data(), plan.idents.size(),
                                 frameSerial, chunk, offset);
                     }
-#ifdef OMW_WGPU_BLOCK_SUM
-                    // OT3-1029 (round 9), osg-bench only: what each draw's shaders read from each block (the
-                    // bytes at its bound slice), folded in draw order: the same for two builds that bind the
-                    // same contents, wherever the slices are.
-                    omw::wg::perf::gBlockSum = (omw::wg::perf::gBlockSum ^ (std::uint64_t(g) << 56 | std::uint64_t(bi) << 48))
-                            * 0x100000001b3ull
-                        ^ omw::wg::perf::wordHash(uniformRing.mirrors[chunk].data() + offset, b.size);
-                    if (omw::wg::perf::gBlockSumLog)
-                        std::fprintf(omw::wg::perf::gBlockSumLog, "F %u %zu %016llx\n", g, bi,
-                            (unsigned long long)omw::wg::perf::wordHash(uniformRing.mirrors[chunk].data() + offset, b.size));
-                    for (const BlockPlan::Member& mem : plan.members) // round 12: by name
-                        omw::wg::perf::namedMember(mem.m->reflection.uniforms[mem.ui].name,
-                            uniformRing.mirrors[chunk].data() + offset + mem.layout.offset, mem.layout.extent);
-#endif
                     if (recording)
                         recordKeptBlock(prog, g, bi, b, plan, direct);
-                    WGPUBuffer ringBuffer = uniformRing.buffers[chunk];
-                    dynamicOffsets.push_back(static_cast<std::uint32_t>(offset));
-                    key.push_back(reinterpret_cast<std::uintptr_t>(ringBuffer));
+                    // OT3-1514 (BR1): bound again by a same-state draw unless it holds the per-draw matrices or
+                    // an answer without a token (asked again every draw), or its unfound asks are not tracked.
+                    if (capture)
+                        lastBind.block(g, bi, !plan.matrices && !direct && !untokened && plan.tracked, chunk, offset);
+                    bindSlice(bi, b, plan, chunk, offset);
                 }
 #ifdef OMW_WGPU_BLOCK_SUM
                 omw::wg::perf::namedFold();
@@ -3296,6 +3374,8 @@
                         ++perf.textureGroupMemo;
                         if (recording)
                             recordKeptTextures(*tp, info, e->bindGroup, e->notes);
+                        if (capture) // OT3-1514 (BR1)
+                            lastBind.textures(g, e->bindGroup, e->notes);
                         WGPUBindGroup kept = static_cast<WGPUBindGroup>(e->bindGroup);
                         if (encState.bindGroup(g, kept, nullptr, 0))
                             passSetBindGroup(g, kept, 0, nullptr);
@@ -3484,6 +3564,8 @@
                     noteRecord = nullptr;
                     if (keepGroup)
                         tp->memo.keep(tp->now.data(), tp->asks.size(), texGen, bindGroupEpoch, bg, tp->notes);
+                    if (capture && keepGroup) // OT3-1514 (BR1): the next draw finds it kept: bound as that hit
+                        lastBind.textures(g, bg, tp->notes);
                 }
                 // OT3-1029 (round 11): a kept draw binds this group again as a texture group kept with its
                 // sources, or as blocks only (looked up again from the frame's slices); nothing else.
@@ -3510,6 +3592,11 @@
                     wgpuComputePassEncoderSetBindGroup(cp, g, bg, dynamicOffsets.size(), dynamicOffsets.data());
                 }
             }
+            // OT3-1514 (BR1): at the generations the lookups above may have moved.
+            if (capture)
+                lastBind.commit(omw::wg::perf::LastBind::Key{ &prog, rp, frameSerial, bindGroupEpoch, texGen });
+            if (fast)
+                ++perf.fastBinds;
             return true;
         }
 
@@ -3689,6 +3776,22 @@
                 I.passBatching ? "on (the scene pass's encoder calls replayed by one JS call per pass; ?wgbatch=0 for direct calls)"
                                : "off (direct emdawnwebgpu calls: ?wgbatch=0 or __omwWgpuBatch = false)");
         }
+        if (I.fastBind < 0)
+        {
+            // OT3-1514 (BR1): on unless ?wgfastbind=0 or globalThis.__omwWgpuFastBind === false (every draw asks all).
+            const int url = EM_ASM_INT({
+                var m = /[?&]wgfastbind=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
+                return m ? (m[1] === "1" ? 1 : 0) : -1;
+            });
+            const int flag = EM_ASM_INT({
+                var b = globalThis.__omwWgpuFastBind;
+                return b === true ? 1 : b === false ? 0 : -1;
+            });
+            I.fastBind = omw::wg::perf::fastBindWanted(url, flag) ? 1 : 0;
+            std::printf("[gpu] same-state bind fast path: %s\n",
+                I.fastBind ? "on (a draw under the previous draw's state asks only its matrices; ?wgfastbind=0 for all)"
+                           : "off (every draw asks every uniform and texture: ?wgfastbind=0 or __omwWgpuFastBind = false)");
+        }
         if (I.arenaMode < 0)
         {
             // OT3-1020: on unless ?wgarena=0 or globalThis.__omwWgpuArena === false (a buffer per
@@ -4024,6 +4127,7 @@
         d.occlusionQuerySet = I.occlusionSet; // WG7: any camera may draw the sun's queries
         I.pass = wgpuCommandEncoderBeginRenderPass(I.encoder, &d);
         I.encState.reset(); // OT3-983: a new encoder has nothing bound
+        I.lastBind.invalidate(); // OT3-1514: a pass handle may come back at an earlier one's address
         I.passQueries = I.occlusionSet != nullptr;
         ++I.stats.passes;
         I.passViewport[0] = I.passViewport[1] = 0.f;
@@ -4624,6 +4728,7 @@
     bool Scene::drawKept(KeptDraw& k, const DrawInputs& matrices)
     {
         Impl& I = *mImpl;
+        I.lastBind.invalidate(); // OT3-1514 (BR1): a kept draw binds its record's groups, not the last full bind's
         if (!k.valid || !I.pass || I.dumping())
             return false;
         auto refuse = [&]() {
@@ -5175,6 +5280,7 @@
         d.occlusionQuerySet = I.occlusionSet; // WG7: the sun's queries draw in the scene camera's pass
         I.pass = wgpuCommandEncoderBeginRenderPass(I.encoder, &d);
         I.encState.reset(); // OT3-983: a new encoder has nothing bound
+        I.lastBind.invalidate(); // OT3-1514: a pass handle may come back at an earlier one's address
         I.passQueries = I.occlusionSet != nullptr;
         omw::wg::post::releaseViews(views); // the pass holds its own references
         ++I.stats.passes;
diff -u a/wasm-build/webgpu/wgpu_scene.hpp b/wasm-build/webgpu/wgpu_scene.hpp
--- a/wasm-build/webgpu/wgpu_scene.hpp
+++ b/wasm-build/webgpu/wgpu_scene.hpp
@@ -224,6 +224,11 @@
             (void)out;
             return false;
         }
+        // OT3-1514 (BR1): true when this draw is under exactly the state the previous draw left (the bridge's
+        // leaf under the previous leaf's StateGraph, nothing applied, set or bound since: wg_perf.hpp
+        // SameStateGate). The scene then binds what the previous full bind of the same program bound and
+        // asks only the per-draw matrices (and any block with an answer without a token). False: ask all.
+        virtual bool sameStateAsPrevious() const { return false; }
         virtual const TextureSource* texture(std::uint32_t unit) const = 0;
         // OT3-982: what the GL program of this draw says about a name uniform() had no value for
         // (scene_logic GlBinding): unused there, read at its default there, or a real miss.
```
