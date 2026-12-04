# WebGL2 still pays OSG's per-leaf uniform walk: 3.6-4.4 ms a frame that OT3-1029 removed only for WebGPU

Pass 47 (2026-12-04). This note is run-free. It uses the Dec 1 frame profiles in
`~/opentes3-work/logs/wg10-2-webgpu-sky/*.cpuprofile`, with wasm names from `wgbeat10`'s `openmw.js.symbols`.
Times are per frame: the profile time divided by the report's frame count (webgl2 126 and 112 frames, webgpu 120
and 97). Priority **P1** for UA1. It is the largest single WebGL2 CPU cost not yet covered by a note.

## What we have now

| per frame (ms) | webgl2 street | webgl2 east-up | webgpu street | webgpu east-up |
|---|---|---|---|---|
| `State::applyUniformList`, self (the merge walk over the stack) | 1.15 | 1.35 | 0 | 0 |
| `PerContextProgram::apply(const Uniform&)`, self (two `std::map` searches) | 2.46 | 3.01 | 0.03 | 0.01 |
| `Uniform::apply`, with the GL call (`wasm-to-js`) | 2.07 | 2.60 | 0.09 | 0.19 |
| WebGPU's replacement, `FastState::applyUniformsFast` (incl.) | — | — | 0.88 | 1.22 |
| **bookkeeping only (the first two rows, or the replacement)** | **3.61** | **4.36** | **0.88** | **1.22** |

- **On WebGL2 the bookkeeping costs 3.6-4.4 ms of a ~30 ms frame** (`frameP50` 29.6). That is 11-13% of the main
  thread's profile, the largest share of any function: `PerContextProgram::apply` is the top self-time row at
  7.6%.
- **What OSG does.** `State::apply(const StateSet*)` (`deps/src/osg/src/osg/State.cpp` ~801) calls
  `applyUniformList` or `applyUniformMap` for every StateSet applied, so for every leaf transition in
  `RenderLeaf::render`.
  - That call walks **the whole merged uniform stack**, about 30-50 uniforms at an exterior: fog, sun, shadow
    matrices, the light list, the material. It is a `std::map<std::string, UniformStack>` merged against the
    StateSet's own map, so the merge compares strings.
  - Each uniform then goes through `PerContextProgram::apply`. That searches `_uniformInfoMap`
    (`std::map<unsigned,…>`, by name id) for the location, and then `_lastAppliedUniformList` for the last
    (uniform, modified count).
  - The GL call is made only when something changed. The searches are made every time.
  - `RenderLeaf::render` adds 1.3-1.6 ms of direct `apply` calls (the builtin `osg_ModelViewMatrix`-style
    uniforms) on top of the 3.0-3.8 ms through `applyUniformList`.
- **WebGPU already fixed this, in OT3-1029.** `wasm-build/webgpu/wg_leaf.hpp` is header-only, free of OSG,
  host-tested in `test/wg_leaf_test.cpp`, and its header comment describes exactly this cost.
  - It keeps a **slot per (program, name id)**, filled once per program link, which holds the location and the
    last-applied entry.
  - It uses **`MergeById`**, the same merge in OSG's order and with OSG's OVERRIDE/PROTECTED rules, keyed by id.
  - The bridge's `FastState::applyUniformsFast` uses both. Its compare/apply/store is
    `PerContextProgram::apply`'s, so the calls made are the same. WebGPU pays 0.9-1.2 ms for the same walk.
  - It is enabled only for the WebGPU leaf (`gLeafMode`, `wgleaf`). The WebGL2 engine still runs stock OSG 3.6.5.
- Uniform name ids are dense: `Uniform::getNameID` hands out `s_uniformNameIDMap.size()`, so a flat vector
  indexed by id works.

## The improvement

- **UA1 (P1): run the WebGL2 draw through the same slot path.**
  - Option a, the smallest change: a `FastState`-style `State::apply(const StateSet*)` for WebGL2. It is
    `applyFast` without the WebGPU parts: `Uniform::apply` really calls GL, and there are no keep-replay or
    `gens` hooks.
  - Option b: patch OSG (`wasm-build/patches`) so that `PerContextProgram` keeps a `std::vector<Slot>` indexed by
    name id, rebuilt in `linkProgram`, and `State::applyUniformList` merges by id.
  - Either way the per-uniform cost becomes an index and a compare. Expected: from 3.6-4.4 ms to about 0.9-1.2
    ms, WebGPU's figure. That **saves about 2.5-3 ms a frame** on every WebGL2 client, roughly 8-10% of the
    frame.
  - Effort: 2-4 days (a or b), plus a host test against OSG's own order (`wg_leaf_test.cpp` already has the
    harness). Rebake: the engine. If option b is chosen, it also needs the builder rebuild (RC1 of
    `perf-osg-refcount-mutex-stale-builder.md`) so that the patched OSG reaches the image: ship it in the same
    builder rebuild.
- **UA2 (P2, after UA1): skip the walk when nothing on the stack changed.**
  - Within one draw traversal, uniform values do not change between leaves, apart from the builtin matrices
    and a few drawables that set uniforms in `drawImplementation` (`RipplesSurface`, `CompositeMapRenderer`,
    post-processing; they call `apply` themselves).
  - A stack generation (bumped on `pushStateSet`/`popStateSet` with uniforms and on program change) lets a leaf
    with the same program, the same generation and a StateSet without uniforms skip the walk entirely.
  - Expected: a further fraction of the remaining ~1 ms. It needs the counters in the measurement plan first.
  - Risk: a stale value on a drawable that changes a uniform behind OSG's back. Gate it with the s989 visual
    diff.
- **UA3 (P3): the GL half.** `Uniform::apply` spends 1.9-2.3 ms in `wasm-to-js`: real `glUniform*` calls,
  through the glue costs of `perf-webgl2-glue-per-call-overhead.md` (GG1-GG4).
  - Count how many calls re-send an unchanged value. A uniform whose modified count moves every frame (a
    callback calling `set` with the same value) uploads again on every program that uses it.
  - A value compare in `Uniform::apply` under a test-hooks counter would show it.

## Measurement plan

1. Under TEST_HOOKS, add counters per frame: leaves, `applyUniformList` calls, uniforms walked, location
   searches, and GL uniform calls. The WebGPU bridge already counts `gOsgFinds` and `gUniformApplies`, so reuse
   those names.
2. Do the same frame-profile run as Dec 1 (`wasm-build/frame-profile.mjs`, both renderers, the same views)
   before and after UA1. Pass: on WebGL2, `applyUniformList` + `PerContextProgram::apply` self time is 1.2 ms or
   less, and the frame p50 drops.
3. The s989 visual parity diff on WebGL2 must be unchanged, because the calls are the same by construction.

## Risks and costs

- Browser: none. It is CPU-only, needs no new GL features, and adds no memory beyond a slot vector per program
  (tens of KB).
- Multiplayer: none (render only). The peer is native and unaffected.
- Assets and licences: none. Engine rebake only (plus the builder rebuild for option b).
- It is cost-saving, so it is on for every tier and raises no budget question (`perf-budget.md`). Low-tier
  WebGL2 laptops gain the most, since they are the most CPU-bound.

## Implementation spec (pass 53, OT3-1510): UA1 option a

Code read for this spec (OpenTES3 at `9df2b86a9`). One correction to the text above: in OSG 3.6.5
`_lastAppliedUniformList` is indexed by **location** (`deps/src/osg/include/osg/Program:307`); only
`getUniformLocation(unsigned)` (`Program:328`, a `std::map::find` on `_uniformInfoMap`) is a tree search. The cost
is that search plus the string-keyed `std::map<std::string, UniformStack>` merge in `State::applyUniformList`
(`include/osg/State:2087`) and `applyUniformMap` (`State:2329`), called from `State::apply(const StateSet*)`
(`src/osg/State.cpp:741`, uniform calls at 803-813 and 870-871).

**Where WebGPU already does it.** `wasm-build/webgpu/osg/osg_wgpu_bridge.cpp`:
- `struct FastState : osg::State` (~4240): `applyUniformsFast` (~4272) and `applyFast` (~4313, a copy of
  `State::apply(const StateSet*)` with the uniform tail swapped).
- `class WgRenderLeaf final : osgUtil::RenderLeaf` (~4503): `render()` moves the StateGraph like OSG and calls
  `applyFast` when the StateGraph changed.
- `class RecordingCullVisitor` (~4569): `reset()` swaps the cull's reused leaves for `WgRenderLeaf`s.
- `installSceneBridge()` (~4652) sets `osgUtil::CullVisitor::prototype()`; it is called only from
  `omw_webgpu_start()` (`wasm-build/webgpu/omw_webgpu.cpp:391`), so WebGL2 never gets the fast leaf.
- The OSG-free pieces: `wasm-build/webgpu/wg_leaf.hpp` (`AppliedSlot` :38, `applyThrough` :49, `MergeById` :124,
  `mergeUniformMap` :185), host-tested by `wasm-build/webgpu/test/wg_leaf_test.cpp`; the private-member access to
  `_lastAppliedUniformList` is `LastAppliedUniformsTag` (bridge ~171-194).

**The change.**
1. New file `wasm-build/webgpu/osg/osg_gl_fastleaf.cpp`, compiled exactly like `osg_wgpu_bridge.cpp` in
   `wasm-build/link-openmw.sh` (the C++20 `em++` call at ~245, added to `WEBGPU_OBJS`). Production bakes are
   dual-renderer (`OMW_WEBGPU=1` in `deploy/build-prod.sh` runs and every chain script), so the file is always in
   a shipped engine. A plain `OMW_WEBGPU=0` test bake simply keeps stock OSG.
2. In it: `GlFastState : osg::State` with `applyFastGl(const StateSet*)` = the bridge's `applyFast` minus
   `gPendingReplay`/`flushKeepReplay`, minus `gens.issued(...)` and `gLeafUniformApplies` (WebGPU bookkeeping);
   `u.apply(ext, location)` stays a real GL call. Slots: `omw::wg::perf::OwnerSlots<AppliedSlot<AppliedEntry>>`
   keyed by `PerContextProgram*` plus a link generation. WebGL2 has no `gLinkCounter`, so key the slot owner on
   (pcp, `pcp->getProgram()->getModifiedCount()`-style link stamp): add a hook in `GlFastState` that bumps a
   per-pcp generation when `_lastAppliedProgramObject` was relinked (OSG calls `resetAppliedUniforms()` on link;
   compare `_lastAppliedUniformList.size()`/ a pcp->_isLinked flip, or simplest: drop the pcp's slots in an
   `osg::Observer` on the Program and on every `Program::dirtyProgram`). Move the shared parts of `FastState`
   (`applyUniformsFast`'s merge lambda, `appliedListOf`) into a header `wasm-build/webgpu/osg/fast_uniforms.hpp`
   so both files use one copy.
3. `GlRenderLeaf : osgUtil::RenderLeaf` with `render()` = OSG's `RenderLeaf::render` (`deps/src/osg/src/osgUtil/
   RenderLeaf.cpp`) but `state.apply(rg->getStateSet())` replaced by `applyFastGl`. Keep OSG's builtin matrix
   uniforms (WebGL2 shaders read `osg_ModelViewMatrix` etc.): call `state.applyProjectionMatrix` /
   `applyModelViewMatrix` exactly as OSG does; only the StateSet apply changes.
4. `GlCullVisitor : osgUtil::CullVisitor` whose `reset()` tops up `_reuseRenderLeafList` with `GlRenderLeaf`
   (copy `RecordingCullVisitor::reset`).
5. `extern "C" EMSCRIPTEN_KEEPALIVE int omw_gl_fastleaf_start()` sets the prototype. Call it from
   `window.omwRendererEngineReady` (`play/index.html` ~2130) **only when `r.chosen !== 'webgpu'`** (the WebGPU
   branch installs its own prototype; only one may win). It must run before `main()` creates the viewer, which
   `omwRendererEngineReady` already guarantees.

**Rollback switch.** `?glleaf=0` or `globalThis.__omwGlLeaf = false` (read once, like `leafMode()` reads
`wgleaf`) keeps stock OSG; the page simply does not call `omw_gl_fastleaf_start`. Log one line
`[gl] draw traversal: fast uniform slots (?glleaf=0 for OSG's)`. Default on once the parity check passes.

**Parity check.** The GL calls are the same by construction (same merge order, same OVERRIDE/PROTECTED rules,
same compare against `(uniform*, modifiedCount)` per location), so:
- Host: extend `wg_leaf_test.cpp` with a WebGL2 case (no tokens) comparing `MergeById` order to OSG's
  `applyUniformList` on the existing fixture stacks.
- Browser, TEST_HOOKS: count `glUniform*` calls per frame (wrap `_glUniform*` in the page when `?glcount=1`) and
  hash (location, value bytes) in call order for 120 frames of a still view: `glleaf=0` and `glleaf=1` must give
  the same count and hash. Do it in s989 (`wasm-build/mp-scenarios/s989-renderer-ab.mjs`) as a WebGL2 sub-entry.
- s989/s990 WebGL2 screenshot diff: identical (image-diff max 0).

**Measurement.** `wasm-build/frame-profile.mjs`, WebGL2, the Dec 1 views (Seyda Neen noon street and east-up),
same bake, `glleaf=0` vs `1`. Target: `applyUniformList`+`applyUniformMap`+`PerContextProgram::apply` self
time **<= 1.2 ms/frame** (from 3.6-4.4), s989 WebGL2 frame p50 down >= 2 ms on the A750.

**Risks.** (1) A relinked program keeping stale slots: a wrong location means a wrong uniform; covered by the
call-hash check plus a test that relinks (shader hot-swap in post-processing, `Program::dirtyProgram`).
(2) Drawables applying uniforms themselves (`RipplesSurface`, `CompositeMapRenderer`, `PingPongCanvas`) call
`PerContextProgram::apply` directly; that writes `_lastAppliedUniformList` the slots read, so it stays coherent
(the bridge relies on the same). (3) Shader composition (`_shaderCompositionEnabled`): off in OpenMW, keep the
branch for safety. Effort 2-3 days. Engine rebake only (no OSG patch, no builder rebuild).

## OSG patch spec (pass 54)

The OSG-side change here (FL1 / SG2 / UA1 option b) is specified, with the one-go staging into `deps/wasm64` and
`openmw-builder64:1`, in `perf-osg-patch-bundle-fl1-sg2-ua1b.md`.

## UA1 plan (pass 105)

Line numbers re-read on OpenTES3 `0a4381114`. They supersede pass 53's `~` figures. One open question from pass
53 is now settled: the slot epoch for WebGL2 needs no new Observer. `omw::wg::glquiet::LinkCounter<Ext>`
(`wasm-build/webgpu/wg_glquiet.hpp:781`, `install` :800, `links()` :819) wraps `glLinkProgram` and
`glProgramBinary` on any `osg::GLExtensions`. It is not tied to the quiet WebGPU context, so the WebGL2 leaf
installs its own counter on the real context's extensions and keys the slots on
`OwnerSlots::of(pcp, links())`, as the bridge does (`osg_wgpu_bridge.cpp:4277`).

**What the port touches**

| file | where (today) | what |
|---|---|---|
| `wasm-build/webgpu/osg/osg_wgpu_bridge.cpp` | `LastAppliedUniformsTag` :171-194; `AppliedUniformList` alias :357; `gAppliedSlots` :4202; `appliedListOf` :4235; `FastState` :4240, `applyUniformsFast` :4272, `applyFast` :4313 | step 1 moves the OSG-generic parts into a header. WebGPU-only parts stay: `fastLeafNow` :4229, keep-replay, `gens`, and `gLeafUniformApplies` |
| `wasm-build/webgpu/osg/fast_uniforms.hpp` (new) | — | the tag, `appliedListOf`, and a `template<class Hooks> applyUniformsFast/applyFast` whose WebGPU hooks are empty for GL |
| `wasm-build/webgpu/wg_leaf.hpp` | `AppliedSlot` :38, `applyThrough` :49, `MergeById` :124, `mergeUniformMap` :185 | unchanged; used as is |
| `wasm-build/webgpu/wg_perf.hpp` | `OwnerSlots` :981 | unchanged |
| `wasm-build/webgpu/osg/osg_gl_fastleaf.cpp` (new) | — | `GlFastState`, `GlRenderLeaf` (copy of `WgRenderLeaf` :4503-4570 without the KeptDraw check), `GlCullVisitor` (copy of `RecordingCullVisitor::reset` :4573-4605), its own `LinkCounter` installed at the first `render`, and `extern "C" omw_gl_fastleaf_start()` |
| `wasm-build/link-openmw.sh` | `WEBGPU_OBJS` :233-251 (the bridge's em++ call :250) | one more em++ call for `osg_gl_fastleaf.cpp`, appended to `WEBGPU_OBJS`, plus `_omw_gl_fastleaf_start` in the exported functions |
| `play/index.html` | `omwRendererEngineReady` :2218 (WebGPU early return :2221), called from :5512 | before the `chosen !== 'webgpu'` return: on WebGL2, unless `?glleaf=0`/`__omwGlLeaf===false`, call `M._omw_gl_fastleaf_start()` and log the one `[gl]` line |
| `wasm-build/webgpu/test/wg_leaf_test.cpp` | — | a WebGL2 (no tokens) merge-order case |
| reference only | `deps/src/osg/src/osg/State.cpp:741` (`State::apply`), uniform tail :803-813, :870-871; `deps/src/osg/src/osgUtil/RenderLeaf.cpp:20` (`render`), `state.apply` :47/:54/:74 | the OSG behaviour each copy must match |

**Order: four steps, each testable on its own**

1. **Extract the header (a refactor; WebGPU's behaviour is unchanged).** Move the tag, `appliedListOf` and the
   merge/apply body of `FastState` into `fast_uniforms.hpp` behind a hooks parameter. `FastState` becomes
   `FastStateT<WgHooks>`.
   - Parity: `wg_leaf_test` passes; a WebGPU bake's s989 `gUniformApplies`/`gOsgFinds` counts and its
     screenshot are identical to the head before the refactor; WebGL2 is untouched (nothing calls the header yet).
2. **Add the GL leaf, built but not called.** Add `osg_gl_fastleaf.cpp` and the `link-openmw.sh` call. Nothing
   calls `omw_gl_fastleaf_start` yet.
   - Parity: the host test gets its WebGL2 merge-order case (`MergeById` against OSG's `applyUniformList`
     order on the fixture stacks, OVERRIDE/PROTECTED included). `grep -c omw_gl_fastleaf_start play/openmw.js` is
     1, and the frame profile is unchanged because the code is not active.
3. **Turn it on for WebGL2 in the page, with `?glleaf=0` to turn it off.** This step gives all of UA1's saving
   (about 2.5-3 ms a frame). Steps 1-2 are inert, and step 4 is UA2.
   - Parity: with `?glcount=1` (TEST_HOOKS), the `glUniform*` call count and the (location, value) hash over 120
     still frames are equal between `glleaf=0` and `glleaf=1`. The s989/s990 WebGL2 image diff is max 0. A relink
     case (post-processing shader hot-swap) passes the same hash check.
   - Measurement: `frame-profile.mjs`, WebGL2, the Dec 1 views. `applyUniformList`+`applyUniformMap`+
     `PerContextProgram::apply` self time is 1.2 ms or less, and p50 drops by at least 2 ms.
4. **(UA2, optional) Skip the walk on an unchanged stack generation.** This only starts after step 3's numbers,
   with the counters from the measurement plan.
   - Parity: the same call hash, plus s989 on the drawables that set their own uniforms (water ripples,
     composite maps, post-processing).

Rebake: an engine rebake after step 3 (steps 1-2 can ride in any bake). No OSG patch and no builder rebuild.
Time-box note: pass 105 wrote the plan only. Step 1's exact diff is the next pass's first item: a mechanical
move of :171-194, :4235-4240 and the uniform tail of :4272-4330, checked with `git apply --check` on a clean
archive copy.

## UA1 step 1 diff (pass 106)

Pass 106 (2026-12-04), run-free: no bake, no harness, no docker. A real `diff -ruN` of edited copies at
`45e8a466d` (4 files, +203/-129). Not applied: notes only. Saved as `~/opentes3-work/gfx-diffs-pass106/ua1-step1.diff`.

**What it does (a refactor; the WebGPU leaf's behaviour is unchanged).**
- New `wasm-build/webgpu/osg/fast_uniforms.hpp` (namespace `omw::fastuniforms`): `LastAppliedUniformsTag` and its
  own `ExposeMember` instantiation of `PerContextProgram::_lastAppliedUniformList`, `AppliedUniformList`,
  `AppliedEntry`, `appliedListOf`, and `template <class Hooks> struct FastUniformState : osg::State` holding
  `applyUniformsFast` (the MergeById / mergeUniformMap walk and `applyThrough`) and `applyFast` (OSG 3.6.5's
  `State::apply(const StateSet*)`), both moved verbatim.
- The hooks contract: `Hooks(pcp)` once per call, `slot(id, fresh)`, `found()` (one getUniformLocation search),
  `issue(u, ext, location)` (the GL call).
- The bridge keeps everything WebGPU: `WgUniformHooks` holds the slots owner (`gAppliedSlots.of(pcp,
  gLinkCounter.links())`), `gLocationGens`, the keep-replay flush (in the constructor, so still before the first
  apply), `gOsgFinds`, `gLeafUniformApplies` and `gens.issued`. `FastState` becomes
  `FastUniformState<WgUniformHooks>` plus `setMatrices`/`refreshBuiltins` (they touch `gBuiltinsStale`, so they
  stay). `fastLeafNow`, `WgRenderLeaf`, `keepDraw` and `uniformsId`/`slotUniform` are untouched (they reach the
  tag through `using omw::fastuniforms::LastAppliedUniformsTag`; ADL finds the header's `get`).
- Order of side effects per call is the same: slots `of()`, `gLocationGens.of()`, flush, then the walk.
  `appliedListOf`/`_glExtensions` are now read after the flush; both are a reference/pointer to members the
  flush never reseats.
- The static guards follow the code: `webgpu-perf.test.ts` reads `applyFast`/`applyUniformsFast` from the header
  and the WebGPU lines from `struct WgUniformHooks` (every old regex kept, retargeted), plus the include and the
  `FastState` base; `webgpu-wgsl.test.ts` looks for the `ExposeMember` instantiation in the header.

**Verified.**
- `git apply --check` clean on a `git archive 45e8a466d` copy and on the worktree; the applied `wasm-build/webgpu`
  is byte-identical to the edited copies.
- `webgpu-perf.test.ts` + `webgpu-wgsl.test.ts` on the applied copy (through `ci/capped.sh`): 81 tests, 73 pass,
  0 fail, 8 skipped (the same skips as the head: no shader tools, no capture).
- `wg_leaf_test` does not include the moved code (it tests `wg_leaf.hpp` alone), and is unchanged; compiled the
  suite's way anyway (`c++ -std=c++17 -O1 -Wall -Wextra -Werror` + ASan/UBSan): **1703243 checks, 0 failed**.
- **Syntax-checked, not built:** `osg/osg_wgpu_bridge.cpp` (with the header) with host g++ `-std=c++20
  -fsyntax-only -DOMW_WEBGPU` against `deps/wasm64/include`, `openmw/`, the GLES headers in
  `wasm-build/webgpu/.tools/gles`, the emdawnwebgpu headers and a stub `emscripten.h`
  (`~/opentes3-work/gfx-diffs-pass106/syn.sh`): rc 0, and with `-Wall -Wextra` 78 warnings before and after, all
  in third-party headers, none in the bridge or the header.

**Caveat for step 2.** The header carries an explicit instantiation definition (`ExposeMember<...>`); with a
second TU (`osg_gl_fastleaf.cpp`) including it, that is two explicit instantiation definitions of the same
specialization, ill-formed NDR by [temp.spec.general]/5. Clang and GCC accept it (the friend is inline) but
step 2 should move the instantiation into one `.cpp` (or keep it in the bridge and declare `get` only in the
header) rather than rely on that.

**Parity still owed (the bake).** s989 on a WebGPU bake: `gUniformApplies`/`gOsgFinds` and the screenshot equal to
the head before the refactor. Rides in any engine bake; no WebGL2 change (nothing calls the header yet).

<details><summary>The diff</summary>

```diff
diff -ruN a/server/test/webgpu-perf.test.ts b/server/test/webgpu-perf.test.ts
--- a/server/test/webgpu-perf.test.ts	2026-12-04 08:01:28.000000000 +0000
+++ b/server/test/webgpu-perf.test.ts	2026-12-04 08:06:56.826857492 +0000
@@ -907,7 +907,11 @@
   assert.equal((set.match(/gBuiltinsStale\.skipped\(\);/g) || []).length, 2);
   assert.match(body(bridge, 'void refreshBuiltins()'), /_projectionMatrixUniform->set\(\*_projection\);[\s\S]*_modelViewMatrixUniform->set\(\*_modelView\);[\s\S]*updateModelViewAndProjectionMatrixUniforms\(\);/);
   // OSG's State::apply(const StateSet*), its uniforms through the slots (never OSG's map walk).
-  const apply = body(bridge, 'void applyFast(const osg::StateSet* dstate)');
+  // (UA1 step 1, OT3-1510: the OSG-generic half lives in osg/fast_uniforms.hpp, the WebGPU half in WgUniformHooks.)
+  const fu = read(join('osg', 'fast_uniforms.hpp'));
+  assert.match(bridge, /#include "fast_uniforms\.hpp"/);
+  assert.match(bridge, /struct FastState : omw::fastuniforms::FastUniformState<WgUniformHooks>/);
+  const apply = body(fu, 'void applyFast(const osg::StateSet* dstate)');
   for (const call of ['applyModeListOnTexUnit(', 'applyAttributeListOnTexUnit(', 'applyModeMapOnTexUnit(', 'applyAttributeMapOnTexUnit(',
     'applyModeList(_modeMap, dstate->getModeList());', 'pushDefineList(_defineMap, dstate->getDefineList());',
     'applyAttributeList(_attributeMap, dstate->getAttributeList());', '_lastAppliedProgramObject->getProgram()->apply(*this);',
@@ -915,12 +919,16 @@
     assert.ok(apply.includes(call), call);
   assert.doesNotMatch(apply, /applyUniformList|applyUniformMap/);
   assert.equal((apply.match(/applyUniformsFast\(/g) || []).length, 4);
-  const fast = body(bridge, 'void applyUniformsFast(const osg::StateSet::UniformList* list)');
-  assert.match(fast, /auto\* owner = gAppliedSlots\.of\(pcp, gLinkCounter\.links\(\)\);/);
+  const fast = body(fu, 'void applyUniformsFast(const osg::StateSet::UniformList* list)');
+  const hooks = body(bridge, 'struct WgUniformHooks');
+  assert.match(hooks, /owner\(gAppliedSlots\.of\(pcp, gLinkCounter\.links\(\)\)\)/);
+  assert.match(hooks, /return gAppliedSlots\.in\(owner, id, fresh\);/);
   assert.match(fast, /omw::wg::leaf::applyThrough\(/);
-  assert.match(fast, /u\.apply\(ext, location\);/);
+  assert.match(fast, /hooks\.issue\(u, ext, location\);/);
+  assert.match(hooks, /u\.apply\(ext, location\);/);
   assert.match(fast, /byId\.merge\(_uniformMap, \*list, osg::StateAttribute::OVERRIDE, osg::StateAttribute::PROTECTED, apply\);/);
   assert.doesNotMatch(fast, /->apply\(|getUniformLocation\(u\.getNameID\(\)\)\s*;/, 'no PerContextProgram::apply');
+  assert.doesNotMatch(hooks, /->apply\(/, 'no PerContextProgram::apply');
   // The setting, and the perf line's count of the leaves drawn this way.
   assert.match(body(bridge, 'int leafMode()'), /\/\[\?&\]wgleaf=\(\[01\]\)\(&\|#\|\$\)\//);
   assert.match(body(bridge, 'int leafMode()'), /globalThis\.__omwWgpuLeaf/);
@@ -945,7 +953,7 @@
   assert.match(ids, /return found\[i\] && out\[i\]\.token != 0 && !fromLeaf && location >= 0 \? location : -2;/);
   assert.match(ids, /memo\.location\[i\] = static_cast<std::int16_t>\(isVolatile \? -1 : location\);/);
   // The leaf's applies are counted by location, and its share of the quiet stubs' count kept apart.
-  const fast = body(bridge, 'void applyUniformsFast(const osg::StateSet::UniformList* list)');
+  const fast = body(bridge, 'struct WgUniformHooks');
   assert.match(fast, /const std::uint64_t before = omw::wg::glquiet::gUniformApplies;\s*u\.apply\(ext, location\);\s*gLeafUniformApplies \+= omw::wg::glquiet::gUniformApplies - before;\s*(\/\/[^\n]*\s*)*gens\.issued\(location(, &u, omw::wg::perf::newValueToken\(\))?\);/);
   assert.match(body(bridge, 'const osg::Uniform* slotUniform(const ProgramAsks& a, const UniformName& name, std::uint64_t& token'), /if \(location && u\)\s*\*location = slot\.location;/);
   const hpp = read('wgpu_scene.hpp');
@@ -1038,7 +1046,7 @@
   assert.match(body(leaf, 'void issued(int location, const void* value = nullptr, std::uint64_t token = 0)'), /mApplied\[static_cast<std::size_t>\(location\)\] = Applied\{ value, token \};/);
   assert.match(leaf, /Applied appliedAt\(int location\) const/);
   const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
-  const fast = body(bridge, 'void applyUniformsFast(const osg::StateSet::UniformList* list)');
+  const fast = body(bridge, 'struct WgUniformHooks');
   assert.match(fast, /gens\.issued\(location, &u, omw::wg::perf::newValueToken\(\)\);/);
   // A refresh reads the record (no name, slot or list search), the uniform's values as lookup() gives them.
   const ids = body(bridge, 'void uniformsId(const UniformAsk* asks, std::size_t n, UniformValue* out, bool* found,');
@@ -1221,7 +1229,7 @@
   assert.match(complete, /if \(ks\.value\.source != top \|\| ks\.value\.version != top->getModifiedCount\(\)\)\s*return refused\(\);/);
   assert.match(complete, /pinGeometry\(slot, g\);/);
   // the replay before the program's next applies and at the frame's end; the StateSet memos per pass
-  assert.match(body(bridge, 'void applyUniformsFast(const osg::StateSet::UniformList* list)'), /flushKeepReplay\(\*pending->record\);/);
+  assert.match(body(bridge, 'struct WgUniformHooks'), /flushKeepReplay\(\*pending->record\);/);
   assert.match(bridge, /flushKeepReplays\(\); \/\/ OT3-1029 \(round 11\)/);
   assert.match(bridge, /passOpen = true;\s*\+\+gKeepSerial;/);
   assert.match(body(bridge, 'int keepMode()'), /\/\[\?&\]wgkeep=\(\[01\]\)\(&\|#\|\$\)\//);
diff -ruN a/server/test/webgpu-wgsl.test.ts b/server/test/webgpu-wgsl.test.ts
--- a/server/test/webgpu-wgsl.test.ts	2026-12-04 08:01:28.000000000 +0000
+++ b/server/test/webgpu-wgsl.test.ts	2026-12-04 08:07:02.657157637 +0000
@@ -692,7 +692,7 @@
   // (OT3-1025: a batch's asks through the program's slots found once, else programUniform.)
   // (OT3-1029: and the location the answer came from.)
   assert.match(br, /const osg::Uniform\* u = asks && asks->slots && n\.sceneId != omw::wg::perf::NameTable::kNone\s*\? slotUniform\(\*asks, n, token, location\)\s*: programUniform\(mState, n\);\n\s+if \(!u\)\n\s+\{\n\s+token = 0;\n\s+u = leafUniform\(mState, n\.name, fromLeaf\);/);
-  assert.match(br, /template struct ExposeAuto<LastAppliedUniformsTag, &osg::Program::PerContextProgram::_lastAppliedUniformList>;/);
+  assert.match(read('wasm-build', 'webgpu', 'osg', 'fast_uniforms.hpp'), /template struct ExposeMember<LastAppliedUniformsTag, &osg::Program::PerContextProgram::_lastAppliedUniformList>;/);
   assert.match(br, /gLeaf = mLeaf\.get\(\);\n\s+gRecorder\.record\(info, drawable\);\n\s+gLeaf = nullptr;/);
   // self-culling terrain reaches the recorder (OMW_WEBGPU only in the engine)
   assert.match(br, /namespace Terrain::WebGpu\n\{\n\s+void onCull\(osg::Drawable& drawable\)/);
diff -ruN a/wasm-build/webgpu/osg/fast_uniforms.hpp b/wasm-build/webgpu/osg/fast_uniforms.hpp
--- a/wasm-build/webgpu/osg/fast_uniforms.hpp	1970-01-01 00:00:00.000000000 +0000
+++ b/wasm-build/webgpu/osg/fast_uniforms.hpp	2026-12-04 08:06:26.421277844 +0000
@@ -0,0 +1,163 @@
+// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
+// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
+// UA1 (OT3-1510), step 1: the OSG-generic half of the WebGPU leaf's uniform path, moved out of
+// osg_wgpu_bridge.cpp unchanged so a WebGL2 leaf can use it too. What is here knows only OSG 3.6.5:
+//   - LastAppliedUniformsTag: PerContextProgram::_lastAppliedUniformList (protected), handed out by an
+//     explicit instantiation (access is not checked there), so openmw/ and OSG stay unpatched;
+//   - FastUniformState<Hooks>: State::apply(const StateSet*) (applyFast, copied from deps/src/osg
+//     State.cpp 3.6.5) whose uniform tail walks the merged stack by name id (wg_leaf.hpp MergeById) and
+//     applies each uniform through a slot per (program, name id) (wg_leaf.hpp applyThrough).
+// What the renderer adds is the Hooks class, built once per applyUniformsFast call with the program:
+//   Hooks(const osg::Program::PerContextProgram* pcp)        the call's set-up (slots owner, epoch, ...)
+//   Slot& slot(unsigned id, bool& fresh)                     the (pcp, id) slot (wg_leaf.hpp AppliedSlot)
+//   void found()                                             a getUniformLocation search was made
+//   void issue(const osg::Uniform&, const osg::GLExtensions*, int location)   the GL call, u.apply(ext, location)
+// The WebGPU bridge's hooks (WgUniformHooks) keep its keep-replay, its location generations and its count
+// of the leaf's applies; a WebGL2 leaf's hooks need only slots and the call.
+#pragma once
+
+#include "../wg_leaf.hpp"
+
+#include <osg/Program>
+#include <osg/State>
+#include <osg/StateSet>
+#include <osg/Uniform>
+
+#include <algorithm>
+#include <type_traits>
+#include <utility>
+
+namespace omw::fastuniforms
+{
+    // An explicit instantiation may name a protected member ([temp.spec.general]/6), and the friend
+    // defined in it hands the member pointer out.
+    template <typename Tag, auto M>
+    struct ExposeMember
+    {
+        friend auto get(Tag) { return M; }
+    };
+    // OT3-248: what the GL program last received per uniform location (Program.cpp
+    // PerContextProgram::apply(const Uniform&)), i.e. GL's own per-program uniform state.
+    struct LastAppliedUniformsTag
+    {
+        friend auto get(LastAppliedUniformsTag);
+    };
+    template struct ExposeMember<LastAppliedUniformsTag, &osg::Program::PerContextProgram::_lastAppliedUniformList>;
+
+    using AppliedUniformList
+        = std::decay_t<decltype(std::declval<const osg::Program::PerContextProgram&>().*get(LastAppliedUniformsTag{}))>;
+    using AppliedEntry = AppliedUniformList::mapped_type;
+
+    // The program's last-applied list (outside FastUniformState: osg::State::get<T> would hide the accessor).
+    inline AppliedUniformList& appliedListOf(const osg::Program::PerContextProgram* pcp)
+    {
+        return const_cast<osg::Program::PerContextProgram*>(pcp)->*get(LastAppliedUniformsTag{});
+    }
+
+    template <class Hooks>
+    struct FastUniformState : osg::State
+    {
+        // PerContextProgram::apply for each uniform of the merged stack (`list`: the StateSet's; null:
+        // the stack alone, State::applyUniformMap), through the per-(program, name id) slots.
+        void applyUniformsFast(const osg::StateSet::UniformList* list)
+        {
+            const osg::Program::PerContextProgram* pcp = _lastAppliedProgramObject;
+            if (!pcp)
+                return;
+            Hooks hooks(pcp);
+            AppliedUniformList& applied = appliedListOf(pcp);
+            const osg::GLExtensions* ext = _glExtensions.get();
+            auto apply = [&](const osg::Uniform& u) {
+                bool fresh = false;
+                const unsigned id = u.getNameID();
+                auto& slot = hooks.slot(id, fresh);
+                omw::wg::leaf::applyThrough(
+                    slot, fresh, u,
+                    [&] {
+                        hooks.found();
+                        return static_cast<int>(pcp->getUniformLocation(id));
+                    },
+                    [&](int location) -> AppliedEntry& { return applied[static_cast<unsigned int>(location)]; },
+                    [&](int location) { hooks.issue(u, ext, location); });
+            };
+            static omw::wg::leaf::MergeById byId;
+            if (list)
+                byId.merge(_uniformMap, *list, osg::StateAttribute::OVERRIDE, osg::StateAttribute::PROTECTED, apply);
+            else
+                omw::wg::leaf::mergeUniformMap(_uniformMap, apply);
+        }
+
+        // State::apply(const StateSet*) (OSG 3.6.5), its uniforms through applyUniformsFast.
+        void applyFast(const osg::StateSet* dstate)
+        {
+            if (!dstate)
+            {
+                apply(); // OSG's (a leaf graph without a StateSet: no such graph in OpenMW's frame)
+                return;
+            }
+            if (_checkGLErrors == ONCE_PER_ATTRIBUTE)
+                checkGLErrors("start of State::apply(StateSet*)");
+            _stateStateStack.push_back(dstate);
+            _currentShaderCompositionUniformList.clear();
+
+            const osg::StateSet::TextureModeList& ds_textureModeList = dstate->getTextureModeList();
+            const osg::StateSet::TextureAttributeList& ds_textureAttributeList = dstate->getTextureAttributeList();
+            unsigned int unitMax = std::max(static_cast<unsigned int>(ds_textureModeList.size()),
+                static_cast<unsigned int>(ds_textureAttributeList.size()));
+            unitMax = std::max(unitMax, static_cast<unsigned int>(_textureModeMapList.size()));
+            unitMax = std::max(unitMax, static_cast<unsigned int>(_textureAttributeMapList.size()));
+            for (unsigned int unit = 0; unit < unitMax; ++unit)
+            {
+                if (unit < ds_textureModeList.size())
+                    applyModeListOnTexUnit(unit, getOrCreateTextureModeMap(unit), ds_textureModeList[unit]);
+                else if (unit < _textureModeMapList.size())
+                    applyModeMapOnTexUnit(unit, _textureModeMapList[unit]);
+
+                if (unit < ds_textureAttributeList.size())
+                    applyAttributeListOnTexUnit(unit, getOrCreateTextureAttributeMap(unit), ds_textureAttributeList[unit]);
+                else if (unit < _textureAttributeMapList.size())
+                    applyAttributeMapOnTexUnit(unit, _textureAttributeMapList[unit]);
+            }
+
+            const osg::Program::PerContextProgram* previousLastAppliedProgramObject = _lastAppliedProgramObject;
+
+            applyModeList(_modeMap, dstate->getModeList());
+            pushDefineList(_defineMap, dstate->getDefineList());
+            applyAttributeList(_attributeMap, dstate->getAttributeList());
+
+            if ((_lastAppliedProgramObject != nullptr) && (previousLastAppliedProgramObject == _lastAppliedProgramObject)
+                && _defineMap.changed)
+                _lastAppliedProgramObject->getProgram()->apply(*this);
+
+            if (_shaderCompositionEnabled)
+            {
+                if (previousLastAppliedProgramObject == _lastAppliedProgramObject || _lastAppliedProgramObject == nullptr)
+                    applyShaderComposition();
+            }
+
+            if (dstate->getUniformList().empty())
+            {
+                if (_currentShaderCompositionUniformList.empty())
+                    applyUniformsFast(nullptr);
+                else
+                    applyUniformsFast(&_currentShaderCompositionUniformList);
+            }
+            else
+            {
+                if (_currentShaderCompositionUniformList.empty())
+                    applyUniformsFast(&dstate->getUniformList());
+                else
+                {
+                    _currentShaderCompositionUniformList.insert(
+                        dstate->getUniformList().begin(), dstate->getUniformList().end());
+                    applyUniformsFast(&_currentShaderCompositionUniformList);
+                }
+            }
+
+            popDefineList(_defineMap, dstate->getDefineList());
+            _stateStateStack.pop_back();
+            if (_checkGLErrors == ONCE_PER_ATTRIBUTE)
+                checkGLErrors("end of State::apply(StateSet*)");
+        }
+    };
+}
diff -ruN a/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp b/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp
--- a/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp	2026-12-04 08:01:28.000000000 +0000
+++ b/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp	2026-12-04 08:06:40.718562327 +0000
@@ -72,6 +72,7 @@
 #include "../wg_post.hpp"
 #include "../wg_shadows.hpp"
 #include "../wgpu_scene.hpp"
+#include "fast_uniforms.hpp"
 
 #include <osg/BlendEquation>
 #include <osg/BlendFunc>
@@ -166,12 +167,8 @@
     {
         friend auto get(RipplesTexturesTag);
     };
-    // OT3-248: what the GL program last received per uniform location (Program.cpp
-    // PerContextProgram::apply(const Uniform&)), i.e. GL's own per-program uniform state.
-    struct LastAppliedUniformsTag
-    {
-        friend auto get(LastAppliedUniformsTag);
-    };
+    // OT3-248: what the GL program last received per uniform location (fast_uniforms.hpp, UA1 step 1).
+    using omw::fastuniforms::LastAppliedUniformsTag;
     // WG7 (OT3-249): NifOsg::ParticleSystem's constant normal (0.3, 0.3, 0.3), which its
     // drawImplementation binds BIND_OVERALL before osgParticle draws: without it the lit particle
     // shaders normalize a zero normal.
@@ -191,7 +188,6 @@
     template struct ExposeAuto<NifParticleNormalTag, &NifOsg::ParticleSystem::mNormalArray>;
     template struct ExposeAuto<QueryResultsTag, &osg::QueryGeometry::_results>;
     template struct ExposeAuto<QueryMutexTag, &osg::QueryGeometry::_mapMutex>;
-    template struct ExposeAuto<LastAppliedUniformsTag, &osg::Program::PerContextProgram::_lastAppliedUniformList>;
     template struct ExposeAuto<RipplesStateTag, &MWRender::RipplesSurface::mState>;
     template struct ExposeAuto<RipplesTexturesTag, &MWRender::RipplesSurface::mTextures>;
     // WG10: PingPongCanvas's per-frame switches and the render targets PostProcessor marked dirty
@@ -353,8 +349,7 @@
     // (the epoch: wg_glquiet.hpp LinkCounter on the context's GLExtensions, installed at the first
     // recorded frame; the GL path's resetAppliedUniforms moves it too, RecorderCallback). Until the
     // counter is installed, and for an ask by name, the searches run as before.
-    using AppliedUniformList
-        = std::decay_t<decltype(std::declval<const osg::Program::PerContextProgram&>().*get(LastAppliedUniformsTag{}))>;
+    using omw::fastuniforms::AppliedUniformList;
     struct PcpUniform
     {
         GLint location = -1;
@@ -4165,7 +4160,7 @@
     //     glUniform* calls in the same order, the same last-applied list.
     // Only while the scene records and the hidden context is quiet (fastLeafNow): before that, and on
     // any other page or after a loss, OSG's own render. ?wgleaf=0 / __omwWgpuLeaf = false: OSG's.
-    using AppliedEntry = AppliedUniformList::mapped_type;
+    using omw::fastuniforms::AppliedEntry;
 
     // OT3-1029 (round 11): a kept draw's applies, into its program's last-applied list (wg_keep.hpp
     // replayApplies) with the WebGPU leaf's record of each (LocationGenerations), unless a link since
@@ -4231,13 +4226,44 @@
             && Scene::instance().ready();
     }
 
-    // The program's last-applied list (outside FastState: osg::State::get<T> would hide the accessor).
-    AppliedUniformList& appliedListOf(const osg::Program::PerContextProgram* pcp)
-    {
-        return const_cast<osg::Program::PerContextProgram*>(pcp)->*get(LastAppliedUniformsTag{});
-    }
+    using omw::fastuniforms::appliedListOf;
 
-    struct FastState : osg::State
+    // UA1 step 1: the WebGPU side of FastUniformState's uniform walk (fast_uniforms.hpp), one per
+    // applyUniformsFast call: the bridge's slots under gLinkCounter's epoch, the program's kept draws'
+    // applies first, the leaf's share of the quiet stubs' count and its per-location record.
+    struct WgUniformHooks
+    {
+        const osg::Program::PerContextProgram* pcp;
+        decltype(gAppliedSlots.of(nullptr, 0)) owner;
+        omw::wg::leaf::LocationGenerations& gens;
+
+        explicit WgUniformHooks(const osg::Program::PerContextProgram* program)
+            : pcp(program)
+            , owner(gAppliedSlots.of(pcp, gLinkCounter.links()))
+            , gens(gLocationGens.of(pcp))
+        {
+            // OT3-1029 (round 11): the program's kept draws' applies first, as if each had applied them.
+            if (const PendingReplays::Slot* pending = gPendingReplay.of(pcp, false); pending && pending->record)
+                flushKeepReplay(*pending->record);
+        }
+        omw::wg::leaf::AppliedSlot<AppliedEntry>& slot(unsigned id, bool& fresh)
+        {
+            return gAppliedSlots.in(owner, id, fresh);
+        }
+        void found() { ++omw::wg::perf::gOsgFinds; }
+        void issue(const osg::Uniform& u, const osg::GLExtensions* ext, int location)
+        {
+            // the quiet stub counts it (gUniformApplies): this leaf's share, by location
+            const std::uint64_t before = omw::wg::glquiet::gUniformApplies;
+            u.apply(ext, location);
+            gLeafUniformApplies += omw::wg::glquiet::gUniformApplies - before;
+            // OT3-1029 (round 8): with what was applied and a token of its own, so a kept
+            // batch answers this location from here (StateInputs::uniformsId).
+            gens.issued(location, &u, omw::wg::perf::newValueToken());
+        }
+    };
+
+    struct FastState : omw::fastuniforms::FastUniformState<WgUniformHooks>
     {
         // State::applyProjectionMatrix / applyModelViewMatrix without the builtin uniforms.
         void setMatrices(const osg::RefMatrix* projection, const osg::RefMatrix* modelView)
@@ -4266,121 +4292,6 @@
                 _modelViewMatrixUniform->set(*_modelView);
             updateModelViewAndProjectionMatrixUniforms();
         }
-
-        // PerContextProgram::apply for each uniform of the merged stack (`list`: the StateSet's; null:
-        // the stack alone, State::applyUniformMap), through the per-(program, name id) slots.
-        void applyUniformsFast(const osg::StateSet::UniformList* list)
-        {
-            const osg::Program::PerContextProgram* pcp = _lastAppliedProgramObject;
-            if (!pcp)
-                return;
-            auto* owner = gAppliedSlots.of(pcp, gLinkCounter.links());
-            AppliedUniformList& applied = appliedListOf(pcp);
-            const osg::GLExtensions* ext = _glExtensions.get();
-            omw::wg::leaf::LocationGenerations& gens = gLocationGens.of(pcp);
-            // OT3-1029 (round 11): the program's kept draws' applies first, as if each had applied them.
-            if (const PendingReplays::Slot* pending = gPendingReplay.of(pcp, false); pending && pending->record)
-                flushKeepReplay(*pending->record);
-            auto apply = [&](const osg::Uniform& u) {
-                bool fresh = false;
-                const unsigned id = u.getNameID();
-                auto& slot = gAppliedSlots.in(owner, id, fresh);
-                omw::wg::leaf::applyThrough(
-                    slot, fresh, u,
-                    [&] {
-                        ++omw::wg::perf::gOsgFinds;
-                        return static_cast<int>(pcp->getUniformLocation(id));
-                    },
-                    [&](int location) -> AppliedEntry& { return applied[static_cast<unsigned int>(location)]; },
-                    [&](int location) {
-                        // the quiet stub counts it (gUniformApplies): this leaf's share, by location
-                        const std::uint64_t before = omw::wg::glquiet::gUniformApplies;
-                        u.apply(ext, location);
-                        gLeafUniformApplies += omw::wg::glquiet::gUniformApplies - before;
-                        // OT3-1029 (round 8): with what was applied and a token of its own, so a kept
-                        // batch answers this location from here (StateInputs::uniformsId).
-                        gens.issued(location, &u, omw::wg::perf::newValueToken());
-                    });
-            };
-            static omw::wg::leaf::MergeById byId;
-            if (list)
-                byId.merge(_uniformMap, *list, osg::StateAttribute::OVERRIDE, osg::StateAttribute::PROTECTED, apply);
-            else
-                omw::wg::leaf::mergeUniformMap(_uniformMap, apply);
-        }
-
-        // State::apply(const StateSet*) (OSG 3.6.5), its uniforms through applyUniformsFast.
-        void applyFast(const osg::StateSet* dstate)
-        {
-            if (!dstate)
-            {
-                apply(); // OSG's (a leaf graph without a StateSet: no such graph in OpenMW's frame)
-                return;
-            }
-            if (_checkGLErrors == ONCE_PER_ATTRIBUTE)
-                checkGLErrors("start of State::apply(StateSet*)");
-            _stateStateStack.push_back(dstate);
-            _currentShaderCompositionUniformList.clear();
-
-            const osg::StateSet::TextureModeList& ds_textureModeList = dstate->getTextureModeList();
-            const osg::StateSet::TextureAttributeList& ds_textureAttributeList = dstate->getTextureAttributeList();
-            unsigned int unitMax = std::max(static_cast<unsigned int>(ds_textureModeList.size()),
-                static_cast<unsigned int>(ds_textureAttributeList.size()));
-            unitMax = std::max(unitMax, static_cast<unsigned int>(_textureModeMapList.size()));
-            unitMax = std::max(unitMax, static_cast<unsigned int>(_textureAttributeMapList.size()));
-            for (unsigned int unit = 0; unit < unitMax; ++unit)
-            {
-                if (unit < ds_textureModeList.size())
-                    applyModeListOnTexUnit(unit, getOrCreateTextureModeMap(unit), ds_textureModeList[unit]);
-                else if (unit < _textureModeMapList.size())
-                    applyModeMapOnTexUnit(unit, _textureModeMapList[unit]);
-
-                if (unit < ds_textureAttributeList.size())
-                    applyAttributeListOnTexUnit(unit, getOrCreateTextureAttributeMap(unit), ds_textureAttributeList[unit]);
-                else if (unit < _textureAttributeMapList.size())
-                    applyAttributeMapOnTexUnit(unit, _textureAttributeMapList[unit]);
-            }
-
-            const osg::Program::PerContextProgram* previousLastAppliedProgramObject = _lastAppliedProgramObject;
-
-            applyModeList(_modeMap, dstate->getModeList());
-            pushDefineList(_defineMap, dstate->getDefineList());
-            applyAttributeList(_attributeMap, dstate->getAttributeList());
-
-            if ((_lastAppliedProgramObject != nullptr) && (previousLastAppliedProgramObject == _lastAppliedProgramObject)
-                && _defineMap.changed)
-                _lastAppliedProgramObject->getProgram()->apply(*this);
-
-            if (_shaderCompositionEnabled)
-            {
-                if (previousLastAppliedProgramObject == _lastAppliedProgramObject || _lastAppliedProgramObject == nullptr)
-                    applyShaderComposition();
-            }
-
-            if (dstate->getUniformList().empty())
-            {
-                if (_currentShaderCompositionUniformList.empty())
-                    applyUniformsFast(nullptr);
-                else
-                    applyUniformsFast(&_currentShaderCompositionUniformList);
-            }
-            else
-            {
-                if (_currentShaderCompositionUniformList.empty())
-                    applyUniformsFast(&dstate->getUniformList());
-                else
-                {
-                    _currentShaderCompositionUniformList.insert(
-                        dstate->getUniformList().begin(), dstate->getUniformList().end());
-                    applyUniformsFast(&_currentShaderCompositionUniformList);
-                }
-            }
-
-            popDefineList(_defineMap, dstate->getDefineList());
-            _stateStateStack.pop_back();
-            if (_checkGLErrors == ONCE_PER_ATTRIBUTE)
-                checkGLErrors("end of State::apply(StateSet*)");
-        }
     };
 
     // OT3-1029 (round 11): OSG's state owes the leaves drawn since it was last applied: a kept leaf applies
```

</details>

## UA1 step 2 diff (pass 107)

Pass 107 (2026-12-04), run-free: no bake, no harness, no docker. A `diff -uN` of edited copies at `ee37233d1`,
**steps 1 and 2 combined** (8 files, +518/-144). Not applied: notes only. Saved as
`~/opentes3-work/gfx-diffs-pass107/ua1-step1-2.diff` (step 1 alone stays in `gfx-diffs-pass106/`).

**What step 2 adds on top of step 1.**
- **The explicit instantiation leaves the header** (pass 106's caveat). A plain move would not work: the friend
  `get` was declared with a deduced (`auto`) return type and is inline, so a TU without the definition can neither
  call it nor name `AppliedUniformList` through it. So:
  - `fast_uniforms.hpp` spells `AppliedUniformList` out (`std::map<unsigned, std::pair<osg::ref_ptr<const
    osg::Uniform>, unsigned>>`, OSG 3.6.5's protected `LastAppliedUniformList`) and only *declares*
    `AppliedUniformList& appliedListOf(const PerContextProgram*)`.
  - New `wasm-build/webgpu/osg/fast_uniforms.cpp` holds the tag and `ExposeMember` in an anonymous namespace (TU
    local), the one `template struct ExposeMember<..., &PerContextProgram::_lastAppliedUniformList>`, and the
    out-of-line `appliedListOf`. The template parameter is typed `AppliedUniformList PerContextProgram::*`, so a
    wrong spelling in the header fails to compile (no separate static_assert needed).
  - The bridge's four `pcp->*get(LastAppliedUniformsTag{})` reads become `appliedListOf(pcp)`. Cost: one
    cross-TU call per read (no LTO in the link), next to a `std::map` search; negligible.
- **New `wasm-build/webgpu/osg/osg_gl_fastleaf.cpp`** (built, never called):
  - `GlUniformHooks`: slots (`OwnerSlots<AppliedSlot<AppliedEntry>>`) keyed on `LinkCounter::links()`, and the GL
    call. No tokens, no keep-replay, no counters. `GlFastState = FastUniformState<GlUniformHooks>`
    (static_assert: same size as `osg::State`, as the bridge's cast relies on).
  - `GlRenderLeaf::render`: OSG 3.6.5 `RenderLeaf::render` line for line, with `state.apply(StateSet*)` replaced
    by `applyFast`. Matrices and the builtin matrix uniforms stay OSG's (WebGL2 shaders read them). It installs its
    `LinkCounter` on the context's `GLExtensions` at the first render (the counter's statics are shared with the
    bridge's `LinkCounter<osg::GLExtensions>`; a second install wraps nothing); without it the leaf is OSG's.
  - **A finding for the epoch:** on WebGL2 nothing bumps the epoch when `Debug::DebugCustomDraw` calls
    `PerContextProgram::resetAppliedUniforms` (`openmw/components/debug/debugdraw.cpp:362`). The bridge bumps in its
    `RecorderCallback`, which only exists under WebGPU. Without a bump, the slots' cached `entry` pointers would
    dangle into the cleared map. The GL leaf bumps after drawing any drawable whose `className()`/`libraryName()`
    is `DebugCustomDraw`/`Debug` (META_Node, so no openmw/ header).
  - `GlCullVisitor`: the bridge's `RecordingCullVisitor::reset` leaf swap, alone.
  - `extern "C" EMSCRIPTEN_KEEPALIVE int omw_gl_fastleaf_start()`: sets the cull visitor prototype; returns 0 if
    another renderer's visitor is already the prototype (the WebGPU bridge's), 1 otherwise. Step 3 must call it
    **before `main()` makes the viewer** (SceneView clones the prototype then), as `omw_webgpu_start` does from
    onRuntimeInitialized. Pass 105's plan put the call in `omwRendererEngineReady`; step 3 has to confirm that runs
    before the viewer exists, or move the call.
- **`link-openmw.sh`:** one loop after the bridge's em++ call compiles `fast_uniforms.cpp` and `osg_gl_fastleaf.cpp`
  (C++20, `gl_compat.h`, `-I$INC`) into `WEBGPU_OBJS`. The export is `EMSCRIPTEN_KEEPALIVE`, like
  `omw_webgpu_start`; `EXPORTED_FUNCTIONS` is unchanged (a deviation from pass 105's table, matching the existing
  practice). So the leaf links only in the `OMW_WEBGPU=1` bake, which is the shipping dual-renderer build.
- **Guards:** `webgpu-wgsl.test.ts` now finds the instantiation in `fast_uniforms.cpp` and asserts the header has
  none; `webgpu-perf.test.ts`'s slotUniform regex reads `appliedListOf(a.pcp)`.
- **`wg_leaf_test.cpp` `webgl2MergeOrder()`:** the GL leaf's walk (MergeById, or `mergeUniformMap` for a StateSet
  without uniforms, each uniform through `applyThrough`, no tokens) against OSG's `applyUniformList` +
  `PerContextProgram::apply` over 200 programs x 150 draws with OVERRIDE/PROTECTED, value changes and links: the
  last-applied list equal after every draw, the GL calls equal **per location** (the order across names differs by
  design) and in count.

**Verified.**
- `git apply --check` clean on a `git archive ee37233d1` copy; after applying, all 8 files byte-identical to the
  edited copies.
- `wg_leaf_test` compiled as `webgpu-logic.test.ts` does (`c++ -std=c++17 -O1 -Wall -Wextra -Werror -g` + ASan/UBSan,
  `-fno-sanitize-recover=all`): **1758562 checks, 0 failed** (was 1703243; the new case adds 249374 GL calls
  compared). Mutation check: passing 0 for the PROTECTED bit in the new case's merge gives 11208 failures.
- `webgpu-perf.test.ts` + `webgpu-wgsl.test.ts` on the applied copy (through `ci/capped.sh`): 81 tests, 73 pass,
  0 fail, 8 skipped (same skips as the head).
- **Syntax-checked, not built:** host g++ `-std=c++20 -fsyntax-only` with pass 106's flags
  (`~/opentes3-work/gfx-diffs-pass107/syn.sh <tree> <file>`): `osg_wgpu_bridge.cpp`, `fast_uniforms.cpp` and
  `osg_gl_fastleaf.cpp` all rc 0. With `-Wall -Wextra`: bridge 78 warnings (78 before), `fast_uniforms.cpp` 5,
  `osg_gl_fastleaf.cpp` 12, all in third-party headers, none in `wasm-build/webgpu/osg/`.

**Still owed.** The em++ compile of the two new files (a bake), `grep -c omw_gl_fastleaf_start play/openmw.js` = 1,
the s989 WebGPU parity from step 1, and an unchanged frame profile (nothing calls the leaf). Step 3 (the page call,
`?glleaf=0`, the `?glcount=1` hash parity) is next.

<details><summary>The diff (steps 1+2)</summary>

```diff
diff -uN a/server/test/webgpu-perf.test.ts b/server/test/webgpu-perf.test.ts
--- a/server/test/webgpu-perf.test.ts
+++ b/server/test/webgpu-perf.test.ts
@@ -368,7 +368,7 @@
   const su = body(bridge, 'const osg::Uniform* slotUniform(const ProgramAsks& a, const UniformName& name, std::uint64_t& token');
   assert.match(su, /PcpUniform& slot = gPcpUniforms\.in\(a\.slots, name\.sceneId, fresh\);/);
   assert.match(su, /if \(fresh\)\s*\{\s*slot\.location = a\.pcp->getUniformLocation\(name\.osgId\);/);
-  assert.match(su, /slot\.applied\.find\(a\.pcp->\*get\(LastAppliedUniformsTag\{\}\), static_cast<unsigned int>\(slot\.location\)\)/);
+  assert.match(su, /slot\.applied\.find\(appliedListOf\(a\.pcp\), static_cast<unsigned int>\(slot\.location\)\)/);
   assert.match(pu, /name\.sceneId != omw::wg::perf::NameTable::kNone && gLinkCounter\.installed\(\)/);
   assert.match(bridge, /omw::wg::perf::OwnerSlots<PcpUniform> gPcpUniforms;/);
   assert.match(bridge, /omw::wg::glquiet::LinkCounter<osg::GLExtensions> gLinkCounter;/);
@@ -907,7 +907,11 @@
   assert.equal((set.match(/gBuiltinsStale\.skipped\(\);/g) || []).length, 2);
   assert.match(body(bridge, 'void refreshBuiltins()'), /_projectionMatrixUniform->set\(\*_projection\);[\s\S]*_modelViewMatrixUniform->set\(\*_modelView\);[\s\S]*updateModelViewAndProjectionMatrixUniforms\(\);/);
   // OSG's State::apply(const StateSet*), its uniforms through the slots (never OSG's map walk).
-  const apply = body(bridge, 'void applyFast(const osg::StateSet* dstate)');
+  // (UA1 step 1, OT3-1510: the OSG-generic half lives in osg/fast_uniforms.hpp, the WebGPU half in WgUniformHooks.)
+  const fu = read(join('osg', 'fast_uniforms.hpp'));
+  assert.match(bridge, /#include "fast_uniforms\.hpp"/);
+  assert.match(bridge, /struct FastState : omw::fastuniforms::FastUniformState<WgUniformHooks>/);
+  const apply = body(fu, 'void applyFast(const osg::StateSet* dstate)');
   for (const call of ['applyModeListOnTexUnit(', 'applyAttributeListOnTexUnit(', 'applyModeMapOnTexUnit(', 'applyAttributeMapOnTexUnit(',
     'applyModeList(_modeMap, dstate->getModeList());', 'pushDefineList(_defineMap, dstate->getDefineList());',
     'applyAttributeList(_attributeMap, dstate->getAttributeList());', '_lastAppliedProgramObject->getProgram()->apply(*this);',
@@ -915,12 +919,16 @@
     assert.ok(apply.includes(call), call);
   assert.doesNotMatch(apply, /applyUniformList|applyUniformMap/);
   assert.equal((apply.match(/applyUniformsFast\(/g) || []).length, 4);
-  const fast = body(bridge, 'void applyUniformsFast(const osg::StateSet::UniformList* list)');
-  assert.match(fast, /auto\* owner = gAppliedSlots\.of\(pcp, gLinkCounter\.links\(\)\);/);
+  const fast = body(fu, 'void applyUniformsFast(const osg::StateSet::UniformList* list)');
+  const hooks = body(bridge, 'struct WgUniformHooks');
+  assert.match(hooks, /owner\(gAppliedSlots\.of\(pcp, gLinkCounter\.links\(\)\)\)/);
+  assert.match(hooks, /return gAppliedSlots\.in\(owner, id, fresh\);/);
   assert.match(fast, /omw::wg::leaf::applyThrough\(/);
-  assert.match(fast, /u\.apply\(ext, location\);/);
+  assert.match(fast, /hooks\.issue\(u, ext, location\);/);
+  assert.match(hooks, /u\.apply\(ext, location\);/);
   assert.match(fast, /byId\.merge\(_uniformMap, \*list, osg::StateAttribute::OVERRIDE, osg::StateAttribute::PROTECTED, apply\);/);
   assert.doesNotMatch(fast, /->apply\(|getUniformLocation\(u\.getNameID\(\)\)\s*;/, 'no PerContextProgram::apply');
+  assert.doesNotMatch(hooks, /->apply\(/, 'no PerContextProgram::apply');
   // The setting, and the perf line's count of the leaves drawn this way.
   assert.match(body(bridge, 'int leafMode()'), /\/\[\?&\]wgleaf=\(\[01\]\)\(&\|#\|\$\)\//);
   assert.match(body(bridge, 'int leafMode()'), /globalThis\.__omwWgpuLeaf/);
@@ -945,7 +953,7 @@
   assert.match(ids, /return found\[i\] && out\[i\]\.token != 0 && !fromLeaf && location >= 0 \? location : -2;/);
   assert.match(ids, /memo\.location\[i\] = static_cast<std::int16_t>\(isVolatile \? -1 : location\);/);
   // The leaf's applies are counted by location, and its share of the quiet stubs' count kept apart.
-  const fast = body(bridge, 'void applyUniformsFast(const osg::StateSet::UniformList* list)');
+  const fast = body(bridge, 'struct WgUniformHooks');
   assert.match(fast, /const std::uint64_t before = omw::wg::glquiet::gUniformApplies;\s*u\.apply\(ext, location\);\s*gLeafUniformApplies \+= omw::wg::glquiet::gUniformApplies - before;\s*(\/\/[^\n]*\s*)*gens\.issued\(location(, &u, omw::wg::perf::newValueToken\(\))?\);/);
   assert.match(body(bridge, 'const osg::Uniform* slotUniform(const ProgramAsks& a, const UniformName& name, std::uint64_t& token'), /if \(location && u\)\s*\*location = slot\.location;/);
   const hpp = read('wgpu_scene.hpp');
@@ -1038,7 +1046,7 @@
   assert.match(body(leaf, 'void issued(int location, const void* value = nullptr, std::uint64_t token = 0)'), /mApplied\[static_cast<std::size_t>\(location\)\] = Applied\{ value, token \};/);
   assert.match(leaf, /Applied appliedAt\(int location\) const/);
   const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
-  const fast = body(bridge, 'void applyUniformsFast(const osg::StateSet::UniformList* list)');
+  const fast = body(bridge, 'struct WgUniformHooks');
   assert.match(fast, /gens\.issued\(location, &u, omw::wg::perf::newValueToken\(\)\);/);
   // A refresh reads the record (no name, slot or list search), the uniform's values as lookup() gives them.
   const ids = body(bridge, 'void uniformsId(const UniformAsk* asks, std::size_t n, UniformValue* out, bool* found,');
@@ -1221,7 +1229,7 @@
   assert.match(complete, /if \(ks\.value\.source != top \|\| ks\.value\.version != top->getModifiedCount\(\)\)\s*return refused\(\);/);
   assert.match(complete, /pinGeometry\(slot, g\);/);
   // the replay before the program's next applies and at the frame's end; the StateSet memos per pass
-  assert.match(body(bridge, 'void applyUniformsFast(const osg::StateSet::UniformList* list)'), /flushKeepReplay\(\*pending->record\);/);
+  assert.match(body(bridge, 'struct WgUniformHooks'), /flushKeepReplay\(\*pending->record\);/);
   assert.match(bridge, /flushKeepReplays\(\); \/\/ OT3-1029 \(round 11\)/);
   assert.match(bridge, /passOpen = true;\s*\+\+gKeepSerial;/);
   assert.match(body(bridge, 'int keepMode()'), /\/\[\?&\]wgkeep=\(\[01\]\)\(&\|#\|\$\)\//);
diff -uN a/server/test/webgpu-wgsl.test.ts b/server/test/webgpu-wgsl.test.ts
--- a/server/test/webgpu-wgsl.test.ts
+++ b/server/test/webgpu-wgsl.test.ts
@@ -692,7 +692,9 @@
   // (OT3-1025: a batch's asks through the program's slots found once, else programUniform.)
   // (OT3-1029: and the location the answer came from.)
   assert.match(br, /const osg::Uniform\* u = asks && asks->slots && n\.sceneId != omw::wg::perf::NameTable::kNone\s*\? slotUniform\(\*asks, n, token, location\)\s*: programUniform\(mState, n\);\n\s+if \(!u\)\n\s+\{\n\s+token = 0;\n\s+u = leafUniform\(mState, n\.name, fromLeaf\);/);
-  assert.match(br, /template struct ExposeAuto<LastAppliedUniformsTag, &osg::Program::PerContextProgram::_lastAppliedUniformList>;/);
+  // UA1 step 2 (OT3-1510): the one explicit instantiation lives in fast_uniforms.cpp, never in the header.
+  assert.match(read('wasm-build', 'webgpu', 'osg', 'fast_uniforms.cpp'), /template struct ExposeMember<LastAppliedUniformsTag, &osg::Program::PerContextProgram::_lastAppliedUniformList>;/);
+  assert.doesNotMatch(read('wasm-build', 'webgpu', 'osg', 'fast_uniforms.hpp'), /template struct ExposeMember/);
   assert.match(br, /gLeaf = mLeaf\.get\(\);\n\s+gRecorder\.record\(info, drawable\);\n\s+gLeaf = nullptr;/);
   // self-culling terrain reaches the recorder (OMW_WEBGPU only in the engine)
   assert.match(br, /namespace Terrain::WebGpu\n\{\n\s+void onCull\(osg::Drawable& drawable\)/);
diff -uN a/wasm-build/link-openmw.sh b/wasm-build/link-openmw.sh
--- a/wasm-build/link-openmw.sh
+++ b/wasm-build/link-openmw.sh
@@ -249,6 +249,15 @@
     -I"$INC/MYGUI" -I"$BUILD/extern/fetched/yaml-cpp/include" -I"$BUILD/_deps/yaml-cpp-src/include" \
     -c "$ROOT/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp" -o "$BUILD/osg_wgpu_bridge.o"
   WEBGPU_OBJS+=("$BUILD/osg_wgpu_bridge.o")
+  # UA1 (OT3-1510) step 2: fast_uniforms.cpp (the one explicit instantiation behind appliedListOf, used
+  # by the bridge and the WebGL2 leaf) and osg_gl_fastleaf.cpp (the WebGL2 render leaf; its
+  # omw_gl_fastleaf_start is EMSCRIPTEN_KEEPALIVE, like omw_webgpu_start). OSG headers only, C++20.
+  for src in fast_uniforms osg_gl_fastleaf; do
+    "$EMSDK_BIN/em++" $ARCH_FLAG -O2 -pthread -fwasm-exceptions -msimd128 -std=c++20 \
+      -include "$OMW_FORCE_INC/gl_compat.h" -I"$INC" \
+      -c "$ROOT/wasm-build/webgpu/osg/$src.cpp" -o "$BUILD/$src.o"
+    WEBGPU_OBJS+=("$BUILD/$src.o")
+  done
   # WGSL modules (the WG5 bake output in wgsl/out + hand-written templates/), with their .reflect
   # sidecars, ride in this bake's openmw.data at /resources/shaders/wgsl. The default bake
   # preloads only fsroot/, so its openmw.data is unchanged.
diff -uN a/wasm-build/webgpu/osg/fast_uniforms.hpp b/wasm-build/webgpu/osg/fast_uniforms.hpp
--- a/wasm-build/webgpu/osg/fast_uniforms.hpp
+++ b/wasm-build/webgpu/osg/fast_uniforms.hpp
@@ -0,0 +1,152 @@
+// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
+// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
+// UA1 (OT3-1510), step 1: the OSG-generic half of the WebGPU leaf's uniform path, moved out of
+// osg_wgpu_bridge.cpp unchanged so a WebGL2 leaf can use it too. What is here knows only OSG 3.6.5:
+//   - appliedListOf: PerContextProgram::_lastAppliedUniformList (protected), handed out by an explicit
+//     instantiation in fast_uniforms.cpp (access is not checked there), so openmw/ and OSG stay unpatched;
+//   - FastUniformState<Hooks>: State::apply(const StateSet*) (applyFast, copied from deps/src/osg
+//     State.cpp 3.6.5) whose uniform tail walks the merged stack by name id (wg_leaf.hpp MergeById) and
+//     applies each uniform through a slot per (program, name id) (wg_leaf.hpp applyThrough).
+// What the renderer adds is the Hooks class, built once per applyUniformsFast call with the program:
+//   Hooks(const osg::Program::PerContextProgram* pcp)        the call's set-up (slots owner, epoch, ...)
+//   Slot& slot(unsigned id, bool& fresh)                     the (pcp, id) slot (wg_leaf.hpp AppliedSlot)
+//   void found()                                             a getUniformLocation search was made
+//   void issue(const osg::Uniform&, const osg::GLExtensions*, int location)   the GL call, u.apply(ext, location)
+// The WebGPU bridge's hooks (WgUniformHooks) keep its keep-replay, its location generations and its count
+// of the leaf's applies; a WebGL2 leaf's hooks need only slots and the call.
+#pragma once
+
+#include "../wg_leaf.hpp"
+
+#include <osg/Program>
+#include <osg/State>
+#include <osg/StateSet>
+#include <osg/Uniform>
+
+#include <algorithm>
+#include <map>
+#include <type_traits>
+#include <utility>
+
+namespace omw::fastuniforms
+{
+    // OT3-248: what the GL program last received per uniform location (Program.cpp
+    // PerContextProgram::apply(const Uniform&)), i.e. GL's own per-program uniform state. The type is
+    // PerContextProgram::LastAppliedUniformList (protected, so spelled out; fast_uniforms.cpp
+    // static_asserts that it is the member's type).
+    using AppliedUniformList = std::map<unsigned int, std::pair<osg::ref_ptr<const osg::Uniform>, unsigned int>>;
+    using AppliedEntry = AppliedUniformList::mapped_type;
+
+    // The program's last-applied list (PerContextProgram::_lastAppliedUniformList). Defined in
+    // fast_uniforms.cpp, the one TU that holds the explicit instantiation reaching the protected member
+    // (UA1 step 2: two TUs with the same explicit instantiation definition would be ill-formed NDR,
+    // [temp.spec.general]/5). Outside FastUniformState: osg::State::get<T> would hide it.
+    AppliedUniformList& appliedListOf(const osg::Program::PerContextProgram* pcp);
+
+    template <class Hooks>
+    struct FastUniformState : osg::State
+    {
+        // PerContextProgram::apply for each uniform of the merged stack (`list`: the StateSet's; null:
+        // the stack alone, State::applyUniformMap), through the per-(program, name id) slots.
+        void applyUniformsFast(const osg::StateSet::UniformList* list)
+        {
+            const osg::Program::PerContextProgram* pcp = _lastAppliedProgramObject;
+            if (!pcp)
+                return;
+            Hooks hooks(pcp);
+            AppliedUniformList& applied = appliedListOf(pcp);
+            const osg::GLExtensions* ext = _glExtensions.get();
+            auto apply = [&](const osg::Uniform& u) {
+                bool fresh = false;
+                const unsigned id = u.getNameID();
+                auto& slot = hooks.slot(id, fresh);
+                omw::wg::leaf::applyThrough(
+                    slot, fresh, u,
+                    [&] {
+                        hooks.found();
+                        return static_cast<int>(pcp->getUniformLocation(id));
+                    },
+                    [&](int location) -> AppliedEntry& { return applied[static_cast<unsigned int>(location)]; },
+                    [&](int location) { hooks.issue(u, ext, location); });
+            };
+            static omw::wg::leaf::MergeById byId;
+            if (list)
+                byId.merge(_uniformMap, *list, osg::StateAttribute::OVERRIDE, osg::StateAttribute::PROTECTED, apply);
+            else
+                omw::wg::leaf::mergeUniformMap(_uniformMap, apply);
+        }
+
+        // State::apply(const StateSet*) (OSG 3.6.5), its uniforms through applyUniformsFast.
+        void applyFast(const osg::StateSet* dstate)
+        {
+            if (!dstate)
+            {
+                apply(); // OSG's (a leaf graph without a StateSet: no such graph in OpenMW's frame)
+                return;
+            }
+            if (_checkGLErrors == ONCE_PER_ATTRIBUTE)
+                checkGLErrors("start of State::apply(StateSet*)");
+            _stateStateStack.push_back(dstate);
+            _currentShaderCompositionUniformList.clear();
+
+            const osg::StateSet::TextureModeList& ds_textureModeList = dstate->getTextureModeList();
+            const osg::StateSet::TextureAttributeList& ds_textureAttributeList = dstate->getTextureAttributeList();
+            unsigned int unitMax = std::max(static_cast<unsigned int>(ds_textureModeList.size()),
+                static_cast<unsigned int>(ds_textureAttributeList.size()));
+            unitMax = std::max(unitMax, static_cast<unsigned int>(_textureModeMapList.size()));
+            unitMax = std::max(unitMax, static_cast<unsigned int>(_textureAttributeMapList.size()));
+            for (unsigned int unit = 0; unit < unitMax; ++unit)
+            {
+                if (unit < ds_textureModeList.size())
+                    applyModeListOnTexUnit(unit, getOrCreateTextureModeMap(unit), ds_textureModeList[unit]);
+                else if (unit < _textureModeMapList.size())
+                    applyModeMapOnTexUnit(unit, _textureModeMapList[unit]);
+
+                if (unit < ds_textureAttributeList.size())
+                    applyAttributeListOnTexUnit(unit, getOrCreateTextureAttributeMap(unit), ds_textureAttributeList[unit]);
+                else if (unit < _textureAttributeMapList.size())
+                    applyAttributeMapOnTexUnit(unit, _textureAttributeMapList[unit]);
+            }
+
+            const osg::Program::PerContextProgram* previousLastAppliedProgramObject = _lastAppliedProgramObject;
+
+            applyModeList(_modeMap, dstate->getModeList());
+            pushDefineList(_defineMap, dstate->getDefineList());
+            applyAttributeList(_attributeMap, dstate->getAttributeList());
+
+            if ((_lastAppliedProgramObject != nullptr) && (previousLastAppliedProgramObject == _lastAppliedProgramObject)
+                && _defineMap.changed)
+                _lastAppliedProgramObject->getProgram()->apply(*this);
+
+            if (_shaderCompositionEnabled)
+            {
+                if (previousLastAppliedProgramObject == _lastAppliedProgramObject || _lastAppliedProgramObject == nullptr)
+                    applyShaderComposition();
+            }
+
+            if (dstate->getUniformList().empty())
+            {
+                if (_currentShaderCompositionUniformList.empty())
+                    applyUniformsFast(nullptr);
+                else
+                    applyUniformsFast(&_currentShaderCompositionUniformList);
+            }
+            else
+            {
+                if (_currentShaderCompositionUniformList.empty())
+                    applyUniformsFast(&dstate->getUniformList());
+                else
+                {
+                    _currentShaderCompositionUniformList.insert(
+                        dstate->getUniformList().begin(), dstate->getUniformList().end());
+                    applyUniformsFast(&_currentShaderCompositionUniformList);
+                }
+            }
+
+            popDefineList(_defineMap, dstate->getDefineList());
+            _stateStateStack.pop_back();
+            if (_checkGLErrors == ONCE_PER_ATTRIBUTE)
+                checkGLErrors("end of State::apply(StateSet*)");
+        }
+    };
+}
diff -uN a/wasm-build/webgpu/osg/fast_uniforms.cpp b/wasm-build/webgpu/osg/fast_uniforms.cpp
--- a/wasm-build/webgpu/osg/fast_uniforms.cpp
+++ b/wasm-build/webgpu/osg/fast_uniforms.cpp
@@ -0,0 +1,37 @@
+// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
+// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
+// UA1 (OT3-1510), step 2: the one explicit instantiation that reaches
+// PerContextProgram::_lastAppliedUniformList (protected), for fast_uniforms.hpp's appliedListOf. It
+// lives in one TU because the WebGPU bridge and the WebGL2 leaf (osg_gl_fastleaf.cpp) both use the
+// header: an explicit instantiation definition repeated across TUs is ill-formed NDR
+// ([temp.spec.general]/5), and the friend it defines is inline, so it must stay in the TU that uses it.
+#include "fast_uniforms.hpp"
+
+#include <type_traits>
+
+namespace omw::fastuniforms
+{
+    namespace
+    {
+        using MemberPointer = AppliedUniformList osg::Program::PerContextProgram::*;
+
+        // An explicit instantiation may name a protected member ([temp.spec.general]/6), and the friend
+        // defined in it hands the member pointer out.
+        struct LastAppliedUniformsTag
+        {
+            friend MemberPointer get(LastAppliedUniformsTag);
+        };
+        template <typename Tag, MemberPointer M>
+        struct ExposeMember
+        {
+            friend MemberPointer get(Tag) { return M; }
+        };
+    }
+    // The member's type is the header's spelled-out AppliedUniformList, or this does not compile.
+    template struct ExposeMember<LastAppliedUniformsTag, &osg::Program::PerContextProgram::_lastAppliedUniformList>;
+
+    AppliedUniformList& appliedListOf(const osg::Program::PerContextProgram* pcp)
+    {
+        return const_cast<osg::Program::PerContextProgram*>(pcp)->*get(LastAppliedUniformsTag{});
+    }
+}
diff -uN a/wasm-build/webgpu/osg/osg_gl_fastleaf.cpp b/wasm-build/webgpu/osg/osg_gl_fastleaf.cpp
--- a/wasm-build/webgpu/osg/osg_gl_fastleaf.cpp
+++ b/wasm-build/webgpu/osg/osg_gl_fastleaf.cpp
@@ -0,0 +1,176 @@
+// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
+// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
+// UA1 (OT3-1510), step 2: the WebGL2 render leaf. OSG's RenderLeaf::render (3.6.5) with the leaf's
+// StateSet applied by FastUniformState::applyFast (fast_uniforms.hpp): the uniform tail walks the
+// merged stack by name id and applies each uniform through a slot per (program, name id), so the
+// getUniformLocation string search and the std::map walk of State::applyUniformList go (pass 105's
+// plan, about 2.5-3 ms a frame on the Dec 1 views). The matrices and OSG's builtin matrix uniforms are
+// OSG's own (WebGL2 draws with them; only the WebGPU leaf drops them).
+//
+// Step 2: built and linked, never called. omw_gl_fastleaf_start (step 3: the page, on WebGL2 unless
+// ?glleaf=0 or __omwGlLeaf === false, before main() makes the viewer) makes GlCullVisitor the cull
+// visitor prototype, so every SceneView's leaves are GlRenderLeaf.
+//
+// The slots' epoch is the program link count (wg_glquiet.hpp LinkCounter, the same static counter the
+// WebGPU bridge uses: installing it twice on one GLExtensions wraps once). Debug::DebugCustomDraw
+// clears a program's last-applied list without a link (PerContextProgram::resetAppliedUniforms, which
+// would leave the slots' entry pointers dangling), so a leaf drawing one moves the epoch after the draw.
+#include "../wg_glquiet.hpp"
+#include "../wg_leaf.hpp"
+#include "../wg_perf.hpp"
+#include "fast_uniforms.hpp"
+
+#include <osg/GLExtensions>
+#include <osg/RenderInfo>
+#include <osg/State>
+#include <osgUtil/CullVisitor>
+#include <osgUtil/RenderLeaf>
+#include <osgUtil/StateGraph>
+
+#include <emscripten.h>
+
+#include <cstdio>
+#include <cstring>
+#include <typeinfo>
+
+namespace
+{
+    omw::wg::glquiet::LinkCounter<osg::GLExtensions> gGlLinks;
+    omw::wg::perf::OwnerSlots<omw::wg::leaf::AppliedSlot<omw::fastuniforms::AppliedEntry>> gGlSlots;
+    bool gGlLeafOn = false;
+
+    // FastUniformState's hooks on WebGL2: the slots and the GL call, nothing else.
+    struct GlUniformHooks
+    {
+        decltype(gGlSlots.of(nullptr, 0)) owner;
+
+        explicit GlUniformHooks(const osg::Program::PerContextProgram* pcp)
+            : owner(gGlSlots.of(pcp, gGlLinks.links()))
+        {
+        }
+        omw::wg::leaf::AppliedSlot<omw::fastuniforms::AppliedEntry>& slot(unsigned id, bool& fresh)
+        {
+            return gGlSlots.in(owner, id, fresh);
+        }
+        void found() {}
+        void issue(const osg::Uniform& u, const osg::GLExtensions* ext, int location) { u.apply(ext, location); }
+    };
+
+    // No members of its own: the osg::State the viewer made is used as one (as the bridge's FastState).
+    using GlFastState = omw::fastuniforms::FastUniformState<GlUniformHooks>;
+    static_assert(sizeof(GlFastState) == sizeof(osg::State));
+
+    // Debug::DebugCustomDraw (META_Node(Debug, DebugCustomDraw)) by name: no openmw/ header needed.
+    bool clearsAppliedUniforms(const osg::Drawable& d)
+    {
+        return std::strcmp(d.className(), "DebugCustomDraw") == 0 && std::strcmp(d.libraryName(), "Debug") == 0;
+    }
+
+    // osgUtil::RenderLeaf::render (OSG 3.6.5, src/osgUtil/RenderLeaf.cpp:20) with state.apply(StateSet*)
+    // replaced by applyFast. Everything else, in the same order.
+    class GlRenderLeaf final : public osgUtil::RenderLeaf
+    {
+    public:
+        GlRenderLeaf()
+            : osgUtil::RenderLeaf(nullptr, nullptr, nullptr)
+        {
+        }
+
+        void render(osg::RenderInfo& renderInfo, osgUtil::RenderLeaf* previous) override
+        {
+            osg::State& state = *renderInfo.getState();
+            if (state.getAbortRendering())
+                return;
+            if (!gGlLinks.installed())
+                if (osg::GLExtensions* ext = osg::GLExtensions::Get(state.getContextID(), false))
+                    if (gGlLinks.install(*ext) || gGlLinks.installed())
+                        std::printf("[gl] uniform applies: per-program slots on (program links counted)\n");
+            if (!gGlLinks.installed())
+            {
+                osgUtil::RenderLeaf::render(renderInfo, previous); // no epoch, no slots: OSG's
+                return;
+            }
+            GlFastState& fast = static_cast<GlFastState&>(state);
+            state.applyProjectionMatrix(_projection.get());
+            state.applyModelViewMatrix(_modelview.get());
+            if (previous)
+            {
+                osgUtil::StateGraph* prev_rg = previous->_parent;
+                osgUtil::StateGraph* prev_rg_parent = prev_rg->_parent;
+                osgUtil::StateGraph* rg = _parent;
+                if (prev_rg_parent != rg->_parent)
+                {
+                    osgUtil::StateGraph::moveStateGraph(state, prev_rg_parent, rg->_parent);
+                    fast.applyFast(rg->getStateSet());
+                }
+                else if (rg != prev_rg)
+                    fast.applyFast(rg->getStateSet());
+            }
+            else
+            {
+                osgUtil::StateGraph::moveStateGraph(state, nullptr, _parent->_parent);
+                fast.applyFast(_parent->getStateSet());
+            }
+            if (state.getUseModelViewAndProjectionUniforms())
+                state.applyModelViewAndProjectionUniformsIfRequired();
+            _drawable->draw(renderInfo);
+            if (clearsAppliedUniforms(*_drawable))
+                omw::wg::glquiet::LinkCounter<osg::GLExtensions>::bump();
+            if (_dynamic)
+                state.decrementDynamicObjectCount();
+        }
+    };
+
+    // The bridge's RecordingCullVisitor::reset leaf swap, alone: every leaf the visitor hands out is a
+    // GlRenderLeaf (topped up to a quarter more than the last cull used; a plain leaf OSG made past the
+    // end last time is replaced, the StateGraphs that still hold it free it).
+    class GlCullVisitor : public osgUtil::CullVisitor
+    {
+    public:
+        GlCullVisitor() = default;
+        GlCullVisitor(const GlCullVisitor& o)
+            : osg::Object(o)
+            , osgUtil::CullVisitor(o)
+        {
+        }
+
+        osgUtil::CullVisitor* clone() const override { return new GlCullVisitor(*this); }
+
+        void reset() override
+        {
+            const std::size_t used = _currentReuseRenderLeafIndex;
+            osgUtil::CullVisitor::reset();
+            auto& list = _reuseRenderLeafList;
+            for (std::size_t i = mGlLeaves; i < list.size(); ++i)
+                if (typeid(*list[i]) != typeid(GlRenderLeaf))
+                    list[i] = new GlRenderLeaf;
+            const std::size_t want = used + used / 4 + 64;
+            while (list.size() < want)
+                list.push_back(new GlRenderLeaf);
+            mGlLeaves = list.size();
+        }
+
+    private:
+        std::size_t mGlLeaves = 0; // _reuseRenderLeafList[0, mGlLeaves) are GlRenderLeaf
+    };
+}
+
+extern "C"
+{
+    // 1 when the WebGL2 leaf is on (now or already), 0 when it cannot be: another renderer's cull
+    // visitor (the WebGPU bridge's RecordingCullVisitor) is the prototype. Must run before main()
+    // creates the viewer (SceneView clones the prototype then). Step 2: nothing calls it.
+    EMSCRIPTEN_KEEPALIVE int omw_gl_fastleaf_start()
+    {
+        if (gGlLeafOn)
+            return 1;
+        osg::ref_ptr<osgUtil::CullVisitor>& proto = osgUtil::CullVisitor::prototype();
+        if (proto.valid() && typeid(*proto) != typeid(osgUtil::CullVisitor))
+            return 0;
+        proto = new GlCullVisitor;
+        gGlLeafOn = true;
+        std::printf("[gl] draw traversal: WebGL2 fast leaves (uniform applies through per-program slots; "
+                    "?glleaf=0 for OSG's)\n");
+        return 1;
+    }
+}
diff -uN a/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp b/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp
--- a/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp
+++ b/wasm-build/webgpu/osg/osg_wgpu_bridge.cpp
@@ -72,6 +72,7 @@
 #include "../wg_post.hpp"
 #include "../wg_shadows.hpp"
 #include "../wgpu_scene.hpp"
+#include "fast_uniforms.hpp"
 
 #include <osg/BlendEquation>
 #include <osg/BlendFunc>
@@ -166,12 +167,9 @@
     {
         friend auto get(RipplesTexturesTag);
     };
-    // OT3-248: what the GL program last received per uniform location (Program.cpp
-    // PerContextProgram::apply(const Uniform&)), i.e. GL's own per-program uniform state.
-    struct LastAppliedUniformsTag
-    {
-        friend auto get(LastAppliedUniformsTag);
-    };
+    // OT3-248: what the GL program last received per uniform location (fast_uniforms.hpp appliedListOf,
+    // defined in fast_uniforms.cpp: UA1 step 2).
+    using omw::fastuniforms::appliedListOf;
     // WG7 (OT3-249): NifOsg::ParticleSystem's constant normal (0.3, 0.3, 0.3), which its
     // drawImplementation binds BIND_OVERALL before osgParticle draws: without it the lit particle
     // shaders normalize a zero normal.
@@ -191,7 +189,6 @@
     template struct ExposeAuto<NifParticleNormalTag, &NifOsg::ParticleSystem::mNormalArray>;
     template struct ExposeAuto<QueryResultsTag, &osg::QueryGeometry::_results>;
     template struct ExposeAuto<QueryMutexTag, &osg::QueryGeometry::_mapMutex>;
-    template struct ExposeAuto<LastAppliedUniformsTag, &osg::Program::PerContextProgram::_lastAppliedUniformList>;
     template struct ExposeAuto<RipplesStateTag, &MWRender::RipplesSurface::mState>;
     template struct ExposeAuto<RipplesTexturesTag, &MWRender::RipplesSurface::mTextures>;
     // WG10: PingPongCanvas's per-frame switches and the render targets PostProcessor marked dirty
@@ -353,8 +350,7 @@
     // (the epoch: wg_glquiet.hpp LinkCounter on the context's GLExtensions, installed at the first
     // recorded frame; the GL path's resetAppliedUniforms moves it too, RecorderCallback). Until the
     // counter is installed, and for an ask by name, the searches run as before.
-    using AppliedUniformList
-        = std::decay_t<decltype(std::declval<const osg::Program::PerContextProgram&>().*get(LastAppliedUniformsTag{}))>;
+    using omw::fastuniforms::AppliedUniformList;
     struct PcpUniform
     {
         GLint location = -1;
@@ -402,7 +398,7 @@
         if (slot.location < 0)
             return nullptr;
         const auto* entry
-            = slot.applied.find(a.pcp->*get(LastAppliedUniformsTag{}), static_cast<unsigned int>(slot.location));
+            = slot.applied.find(appliedListOf(a.pcp), static_cast<unsigned int>(slot.location));
         const osg::Uniform* u = entry ? entry->first.get() : nullptr;
         if (location && u)
             *location = slot.location; // OT3-1029: where the answer came from
@@ -429,7 +425,7 @@
         const GLint location = pcp->getUniformLocation(name.osgId);
         if (location < 0)
             return nullptr;
-        const auto& applied = pcp->*get(LastAppliedUniformsTag{});
+        const auto& applied = appliedListOf(pcp);
         const auto it = applied.find(static_cast<unsigned int>(location));
         return it != applied.end() ? it->second.first.get() : nullptr;
     }
@@ -1460,7 +1456,7 @@
             const GLint location = pcp->getUniformLocation(std::string(name));
             if (location < 0)
                 return GlBinding::Inactive;
-            const auto& applied = pcp->*get(LastAppliedUniformsTag{});
+            const auto& applied = appliedListOf(pcp);
             return applied.find(static_cast<unsigned int>(location)) != applied.end() ? GlBinding::Set
                                                                                        : GlBinding::NeverSet;
         }
@@ -2515,7 +2511,7 @@
         const osg::StateSet* sets[omw::wg::keep::kMaxDepth];
         for (std::uint32_t l = 0; l < chain.depth; ++l)
             sets[l] = static_cast<const osg::StateSet*>(chain.sets[l]);
-        const AppliedUniformList& applied = pcp->*get(LastAppliedUniformsTag{});
+        const AppliedUniformList& applied = appliedListOf(pcp);
         r.sources.reserve(slot.scene.sources.size());
         for (std::uint32_t i = 0; i < slot.scene.sources.size(); ++i)
         {
@@ -4165,7 +4161,7 @@
     //     glUniform* calls in the same order, the same last-applied list.
     // Only while the scene records and the hidden context is quiet (fastLeafNow): before that, and on
     // any other page or after a loss, OSG's own render. ?wgleaf=0 / __omwWgpuLeaf = false: OSG's.
-    using AppliedEntry = AppliedUniformList::mapped_type;
+    using omw::fastuniforms::AppliedEntry;
 
     // OT3-1029 (round 11): a kept draw's applies, into its program's last-applied list (wg_keep.hpp
     // replayApplies) with the WebGPU leaf's record of each (LocationGenerations), unless a link since
@@ -4231,13 +4227,42 @@
             && Scene::instance().ready();
     }
 
-    // The program's last-applied list (outside FastState: osg::State::get<T> would hide the accessor).
-    AppliedUniformList& appliedListOf(const osg::Program::PerContextProgram* pcp)
-    {
-        return const_cast<osg::Program::PerContextProgram*>(pcp)->*get(LastAppliedUniformsTag{});
-    }
+    // UA1 step 1: the WebGPU side of FastUniformState's uniform walk (fast_uniforms.hpp), one per
+    // applyUniformsFast call: the bridge's slots under gLinkCounter's epoch, the program's kept draws'
+    // applies first, the leaf's share of the quiet stubs' count and its per-location record.
+    struct WgUniformHooks
+    {
+        const osg::Program::PerContextProgram* pcp;
+        decltype(gAppliedSlots.of(nullptr, 0)) owner;
+        omw::wg::leaf::LocationGenerations& gens;
+
+        explicit WgUniformHooks(const osg::Program::PerContextProgram* program)
+            : pcp(program)
+            , owner(gAppliedSlots.of(pcp, gLinkCounter.links()))
+            , gens(gLocationGens.of(pcp))
+        {
+            // OT3-1029 (round 11): the program's kept draws' applies first, as if each had applied them.
+            if (const PendingReplays::Slot* pending = gPendingReplay.of(pcp, false); pending && pending->record)
+                flushKeepReplay(*pending->record);
+        }
+        omw::wg::leaf::AppliedSlot<AppliedEntry>& slot(unsigned id, bool& fresh)
+        {
+            return gAppliedSlots.in(owner, id, fresh);
+        }
+        void found() { ++omw::wg::perf::gOsgFinds; }
+        void issue(const osg::Uniform& u, const osg::GLExtensions* ext, int location)
+        {
+            // the quiet stub counts it (gUniformApplies): this leaf's share, by location
+            const std::uint64_t before = omw::wg::glquiet::gUniformApplies;
+            u.apply(ext, location);
+            gLeafUniformApplies += omw::wg::glquiet::gUniformApplies - before;
+            // OT3-1029 (round 8): with what was applied and a token of its own, so a kept
+            // batch answers this location from here (StateInputs::uniformsId).
+            gens.issued(location, &u, omw::wg::perf::newValueToken());
+        }
+    };
 
-    struct FastState : osg::State
+    struct FastState : omw::fastuniforms::FastUniformState<WgUniformHooks>
     {
         // State::applyProjectionMatrix / applyModelViewMatrix without the builtin uniforms.
         void setMatrices(const osg::RefMatrix* projection, const osg::RefMatrix* modelView)
@@ -4266,121 +4291,6 @@
                 _modelViewMatrixUniform->set(*_modelView);
             updateModelViewAndProjectionMatrixUniforms();
         }
-
-        // PerContextProgram::apply for each uniform of the merged stack (`list`: the StateSet's; null:
-        // the stack alone, State::applyUniformMap), through the per-(program, name id) slots.
-        void applyUniformsFast(const osg::StateSet::UniformList* list)
-        {
-            const osg::Program::PerContextProgram* pcp = _lastAppliedProgramObject;
-            if (!pcp)
-                return;
-            auto* owner = gAppliedSlots.of(pcp, gLinkCounter.links());
-            AppliedUniformList& applied = appliedListOf(pcp);
-            const osg::GLExtensions* ext = _glExtensions.get();
-            omw::wg::leaf::LocationGenerations& gens = gLocationGens.of(pcp);
-            // OT3-1029 (round 11): the program's kept draws' applies first, as if each had applied them.
-            if (const PendingReplays::Slot* pending = gPendingReplay.of(pcp, false); pending && pending->record)
-                flushKeepReplay(*pending->record);
-            auto apply = [&](const osg::Uniform& u) {
-                bool fresh = false;
-                const unsigned id = u.getNameID();
-                auto& slot = gAppliedSlots.in(owner, id, fresh);
-                omw::wg::leaf::applyThrough(
-                    slot, fresh, u,
-                    [&] {
-                        ++omw::wg::perf::gOsgFinds;
-                        return static_cast<int>(pcp->getUniformLocation(id));
-                    },
-                    [&](int location) -> AppliedEntry& { return applied[static_cast<unsigned int>(location)]; },
-                    [&](int location) {
-                        // the quiet stub counts it (gUniformApplies): this leaf's share, by location
-                        const std::uint64_t before = omw::wg::glquiet::gUniformApplies;
-                        u.apply(ext, location);
-                        gLeafUniformApplies += omw::wg::glquiet::gUniformApplies - before;
-                        // OT3-1029 (round 8): with what was applied and a token of its own, so a kept
-                        // batch answers this location from here (StateInputs::uniformsId).
-                        gens.issued(location, &u, omw::wg::perf::newValueToken());
-                    });
-            };
-            static omw::wg::leaf::MergeById byId;
-            if (list)
-                byId.merge(_uniformMap, *list, osg::StateAttribute::OVERRIDE, osg::StateAttribute::PROTECTED, apply);
-            else
-                omw::wg::leaf::mergeUniformMap(_uniformMap, apply);
-        }
-
-        // State::apply(const StateSet*) (OSG 3.6.5), its uniforms through applyUniformsFast.
-        void applyFast(const osg::StateSet* dstate)
-        {
-            if (!dstate)
-            {
-                apply(); // OSG's (a leaf graph without a StateSet: no such graph in OpenMW's frame)
-                return;
-            }
-            if (_checkGLErrors == ONCE_PER_ATTRIBUTE)
-                checkGLErrors("start of State::apply(StateSet*)");
-            _stateStateStack.push_back(dstate);
-            _currentShaderCompositionUniformList.clear();
-
-            const osg::StateSet::TextureModeList& ds_textureModeList = dstate->getTextureModeList();
-            const osg::StateSet::TextureAttributeList& ds_textureAttributeList = dstate->getTextureAttributeList();
-            unsigned int unitMax = std::max(static_cast<unsigned int>(ds_textureModeList.size()),
-                static_cast<unsigned int>(ds_textureAttributeList.size()));
-            unitMax = std::max(unitMax, static_cast<unsigned int>(_textureModeMapList.size()));
-            unitMax = std::max(unitMax, static_cast<unsigned int>(_textureAttributeMapList.size()));
-            for (unsigned int unit = 0; unit < unitMax; ++unit)
-            {
-                if (unit < ds_textureModeList.size())
-                    applyModeListOnTexUnit(unit, getOrCreateTextureModeMap(unit), ds_textureModeList[unit]);
-                else if (unit < _textureModeMapList.size())
-                    applyModeMapOnTexUnit(unit, _textureModeMapList[unit]);
-
-                if (unit < ds_textureAttributeList.size())
-                    applyAttributeListOnTexUnit(unit, getOrCreateTextureAttributeMap(unit), ds_textureAttributeList[unit]);
-                else if (unit < _textureAttributeMapList.size())
-                    applyAttributeMapOnTexUnit(unit, _textureAttributeMapList[unit]);
-            }
-
-            const osg::Program::PerContextProgram* previousLastAppliedProgramObject = _lastAppliedProgramObject;
-
-            applyModeList(_modeMap, dstate->getModeList());
-            pushDefineList(_defineMap, dstate->getDefineList());
-            applyAttributeList(_attributeMap, dstate->getAttributeList());
-
-            if ((_lastAppliedProgramObject != nullptr) && (previousLastAppliedProgramObject == _lastAppliedProgramObject)
-                && _defineMap.changed)
-                _lastAppliedProgramObject->getProgram()->apply(*this);
-
-            if (_shaderCompositionEnabled)
-            {
-                if (previousLastAppliedProgramObject == _lastAppliedProgramObject || _lastAppliedProgramObject == nullptr)
-                    applyShaderComposition();
-            }
-
-            if (dstate->getUniformList().empty())
-            {
-                if (_currentShaderCompositionUniformList.empty())
-                    applyUniformsFast(nullptr);
-                else
-                    applyUniformsFast(&_currentShaderCompositionUniformList);
-            }
-            else
-            {
-                if (_currentShaderCompositionUniformList.empty())
-                    applyUniformsFast(&dstate->getUniformList());
-                else
-                {
-                    _currentShaderCompositionUniformList.insert(
-                        dstate->getUniformList().begin(), dstate->getUniformList().end());
-                    applyUniformsFast(&_currentShaderCompositionUniformList);
-                }
-            }
-
-            popDefineList(_defineMap, dstate->getDefineList());
-            _stateStateStack.pop_back();
-            if (_checkGLErrors == ONCE_PER_ATTRIBUTE)
-                checkGLErrors("end of State::apply(StateSet*)");
-        }
     };
 
     // OT3-1029 (round 11): OSG's state owes the leaves drawn since it was last applied: a kept leaf applies
diff -uN a/wasm-build/webgpu/test/wg_leaf_test.cpp b/wasm-build/webgpu/test/wg_leaf_test.cpp
--- a/wasm-build/webgpu/test/wg_leaf_test.cpp
+++ b/wasm-build/webgpu/test/wg_leaf_test.cpp
@@ -13,6 +13,8 @@
 //   - OT3-1029 (round 7): refreshApplied (the applies since, through the batch's LocationIndex)
 //     answers again exactly the asks refreshChanged answers, each once, and falls back to it when the
 //     apply log does not reach back; LocationIndex finds every location it holds;
+//   - UA1 step 2: the WebGL2 leaf's walk (MergeById + applyThrough) issues, per location, the GL calls
+//     OSG issues (OVERRIDE/PROTECTED, links, a StateSet without uniforms);
 //   - the ?wgleaf switch and the builtin staleness flag.
 #include "../wg_leaf.hpp"
 #include "check.hpp"
@@ -298,6 +300,83 @@
         }
     }
 
+    // UA1 step 2 (OT3-1510): the WebGL2 leaf's walk, as FastUniformState runs it with GlUniformHooks
+    // (no tokens, no keep-replay): MergeById over the stack and the StateSet's list (mergeUniformMap
+    // when the StateSet has none), each uniform through applyThrough, against OSG's applyUniformList /
+    // applyUniformMap and PerContextProgram::apply, with OVERRIDE/PROTECTED stacks, value changes and
+    // links. The order across names differs (by design); per location the GL calls must be the same
+    // sequence, and the program's last-applied list the same after every draw.
+    void webgl2MergeOrder()
+    {
+        long glCalls = 0;
+        for (int round = 0; round < 200; ++round)
+        {
+            std::vector<std::pair<int, const Uniform*>> osgCalls, ourCalls;
+            Pcp osgPcp, ourPcp;
+            osgPcp.calls = &osgCalls;
+            auto link = [&] {
+                osgPcp.uniformInfo.clear();
+                for (unsigned n = 0; n < gNames.size(); ++n)
+                    if (rnd(4) != 0)
+                        osgPcp.uniformInfo[n] = static_cast<int>(n) + 3;
+                ourPcp.uniformInfo = osgPcp.uniformInfo;
+                osgPcp.lastApplied.clear();
+                ourPcp.lastApplied.clear();
+            };
+            link();
+            std::vector<L::AppliedSlot<Applied::mapped_type>> slots;
+            std::vector<bool> filled;
+            static L::MergeById byId;
+            for (int draw = 0; draw < 150; ++draw)
+            {
+                if (rnd(40) == 0)
+                {
+                    link();
+                    filled.assign(filled.size(), false);
+                }
+                UniformMap map;
+                UniformList list;
+                randomInputs(map, list);
+                const bool noList = rnd(5) == 0; // a StateSet without uniforms: State::applyUniformMap
+                if (noList)
+                    list.clear();
+                for (auto& u : gPool)
+                    if (rnd(50) == 0)
+                        ++u->modified;
+                osgCalls.clear();
+                ourCalls.clear();
+                osgApplyUniformList(map, list, [&](const Uniform& u) { osgPcp.apply(u); });
+                auto apply = [&](const Uniform& u) {
+                    if (u.id >= slots.size())
+                    {
+                        slots.resize(u.id + 1);
+                        filled.resize(u.id + 1, false);
+                    }
+                    const bool fresh = !filled[u.id];
+                    filled[u.id] = true;
+                    L::applyThrough(
+                        slots[u.id], fresh, u, [&] { return ourPcp.getUniformLocation(u.id); },
+                        [&](int location) -> Applied::mapped_type& { return ourPcp.lastApplied[static_cast<unsigned>(location)]; },
+                        [&](int location) { ourCalls.push_back({ location, &u }); });
+                };
+                if (noList)
+                    L::mergeUniformMap(map, apply);
+                else
+                    byId.merge(map, list, kOverride, kProtected, apply);
+                CHECK(sameApplied(osgPcp.lastApplied, ourPcp.lastApplied));
+                std::map<int, std::vector<const Uniform*>> a, b;
+                for (auto& [l, u] : osgCalls)
+                    a[l].push_back(u);
+                for (auto& [l, u] : ourCalls)
+                    b[l].push_back(u);
+                CHECK(a == b);
+                CHECK(osgCalls.size() == ourCalls.size());
+                glCalls += static_cast<long>(ourCalls.size());
+            }
+        }
+        std::printf("  webgl2 merge order: 200 programs x 150 draws, %ld GL calls, the same per location\n", glCalls);
+    }
+
     // A program's values per location; a block of asks answered from them. A kept batch refreshed at
     // the locations applied since must equal a batch asked whole.
     void keptAnswers()
@@ -572,6 +651,7 @@
     setup();
     mergeOrder();
     applyThroughLikeOsg();
+    webgl2MergeOrder();
     keptAnswers();
     appliedRefresh();
     appliedRecords();
```

</details>

## UA1 step 3 diff (pass 108)

Pass 108 (2026-12-04), run-free: no bake, no harness, no docker. Step 3 turns the WebGL2 leaf on from the page,
with `?glleaf=0` (or `window.__omwGlLeaf = false` before boot) to turn it off. Step 3 alone is 2 files, +67/-1;
**steps 1-3 combined** are 10 files, +549/-135, saved as `~/opentes3-work/gfx-diffs-pass108/ua1-step1-3.diff`
(step 3 alone: `step3c.diff` beside it). Not applied: notes only.

**Where the call goes, and why there.** Pass 107 required the call to run before `main()` makes the viewer,
because `omw_gl_fastleaf_start` sets the cull visitor *prototype* and `SceneView` clones the prototype when the
viewer is built. Read in `play/index.html` (OpenTES3 `e3832514f`):
- `Module.preRun` (:2838) runs before the wasm instance exists, so `Module._omw_gl_fastleaf_start` is not there
  yet. Too early.
- `Module.onRuntimeInitialized` (:5503) runs after instantiation and before emscripten's `callMain`
  (`doRun`: `initRuntime` -> `onRuntimeInitialized` -> `preMain` -> `callMain`). It already calls
  `window.omwRendererEngineReady(Module)` (:5512), which is where `omw_webgpu_start` is called (:2239) for the same
  reason (its comment at :2213: "after instantiation and BEFORE main() creates the GL context").
- Anything later (the frame pump, the `[boot]` marks, the engine's own Lua) runs after the viewer exists, so the
  prototype would never be cloned and the leaf would silently stay off.
So pass 105's choice stands: `omwRendererEngineReady`. The call sits on **both** WebGL2 exits of that function:
the normal one (`!r || r.chosen !== 'webgpu'`, which covers a default boot where `__omwRenderer` may be unset) and
the `engine-without-webgpu` fallback. It never runs on a WebGPU boot (the bridge's `RecordingCullVisitor` owns the
prototype; `omw_gl_fastleaf_start` would return 0 there anyway).

**What the page does.**
- New top-level `omwGlLeafStart(M, r, search, flag)` returns `'webgpu' | 'off' | 'absent' | 'on' | 'refused' |
  'threw'`. `?glleaf=0` matches exactly (`glleaf=01` does not); `absent` is an engine without the export (any bake
  before step 2, or a non-`OMW_WEBGPU` link), which stays silent.
- `omwRendererEngineReady` stores the result in `window.__omwGlLeafState` (for harness and `frame-profile.mjs` rows)
  and logs one `[gl] fast uniform leaf: on|off` line; `refused`/`threw` log as `err` so they reach `/clientlog`.
- No HUD, no chat line (clean-HUD rule): the log line is the debug console only.

**Test (fails before, passes after).** New `server/test/glleaf-page.test.ts` (skips when `play/` is absent, as the
peer image build needs): the helper's six outcomes, `?glleaf=0` and the flag never call the engine, a WebGPU boot
never calls it; and statically that `omwRendererEngineReady` calls it on both WebGL2 exits, before
`_omw_webgpu_start()`, that `omwRendererEngineReady(Module)` sits in `onRuntimeInitialized`, and that there is exactly
one caller of `_omw_gl_fastleaf_start(`. On the head without the diff both fail (`omwGlLeafStart is missing`; no call in
`omwRendererEngineReady`).

**Verified.**
- `git apply --check` clean on a full `git archive e3832514f` copy, then applied; `play/index.html`, the new test and
  `osg_gl_fastleaf.cpp` byte-identical to the edited copies.
- `node --check` on all 6 inline `<script>` blocks of the applied `play/index.html`: 0 failures.
- On the applied copy, through `ci/capped.sh 4`: `glleaf-page`, `renderer-select`, `webgpu-perf`, `webgpu-wgsl`:
  **107 tests, 99 pass, 0 fail, 8 skipped** (the 8 are pass 107's skips).
- Against the pass 104 diffs at this head: UA1 then WT1+BR1, SG1, GG1/GG2, AU1 all apply with `git apply`, and each
  of the four before UA1 too; `bash -n link-openmw.sh` on the all-six result. See INDEX.md "Apply order".

**Still owed (all need a bake).** The em++ compile of `fast_uniforms.cpp`/`osg_gl_fastleaf.cpp`;
`grep -c omw_gl_fastleaf_start play/openmw.js` = 1; a WebGL2 boot logs `[gl] fast uniform leaf: on`; step 3's parity
(`?glcount=1` call count and (location, value) hash equal between `glleaf=0` and default over 120 still frames, s989/
s990 WebGL2 image diff max 0, a post-processing relink case) and its measurement (uniform walk self time <= 1.2 ms,
p50 -2 ms on the Dec 1 views). If parity fails, the page default flips to off (`__omwGlLeaf = false`) rather than a
revert. Step 4 (UA2) waits for those numbers.

<details><summary>The step 3 diff (on top of steps 1+2)</summary>

```diff
diff -uN a/play/index.html b/play/index.html
--- a/play/index.html
+++ b/play/index.html
@@ -2210,6 +2210,16 @@
      setTimeout(function(){ location.reload(); }, 2500);
      return true;
    };
+   // OT3-1510 (UA1 step 3): start the engine's WebGL2 fast uniform leaf (osg_gl_fastleaf.cpp).
+   // Returns what happened: 'webgpu' (not a WebGL2 boot), 'off' (?glleaf=0 or
+   // window.__omwGlLeaf === false), 'absent' (an engine without the export), 'on', 'refused'
+   // (another renderer's cull visitor is already the prototype) or 'threw'.
+   function omwGlLeafStart(M, r, search, flag){
+     if (r && r.chosen === 'webgpu') return 'webgpu';
+     if (/[?&]glleaf=0(?:&|$)/.test(search || '') || flag === false) return 'off';
+     if (!M || typeof M._omw_gl_fastleaf_start !== 'function') return 'absent';
+     try { return M._omw_gl_fastleaf_start() ? 'on' : 'refused'; } catch (e) { return 'threw'; }
+   }
    // Called from Module.onRuntimeInitialized, after instantiation and BEFORE main() creates the
    // GL context. The only point where the page can see whether this engine was baked with
    // WebGPU (the export) and still move the GL context off #canvas: a canvas holds one context
@@ -2218,10 +2228,18 @@
    window.omwRendererEngineReady = function(M){
      var r = window.__omwRenderer;
      window.__omwEngineWebGpu = !!(M && typeof M._omw_webgpu_start === 'function');
-     if (!r || r.chosen !== 'webgpu') return;
+     // OT3-1510 (UA1 step 3): a WebGL2 boot swaps OSG's uniform walk for the fast leaf. Here,
+     // because the leaf is a cull visitor prototype and main() clones it when it makes the viewer.
+     var glLeaf = function(){
+       var s = omwGlLeafStart(M, r, location.search, window.__omwGlLeaf);
+       window.__omwGlLeafState = s;
+       if (s !== 'absent' && s !== 'webgpu') append('[gl] fast uniform leaf: ' + s, s === 'on' || s === 'off' ? undefined : 'err');
+     };
+     if (!r || r.chosen !== 'webgpu') { glLeaf(); return; }
      if (typeof M._omw_webgpu_start !== 'function') {
        r.chosen = 'webgl2'; r.fellBack = true; r.reason = 'engine-without-webgpu';
        append(omwRendererLine(r, null), 'err');
+       glLeaf();
        return;
      }
      var main = document.getElementById('canvas');
diff -uN a/server/test/glleaf-page.test.ts b/server/test/glleaf-page.test.ts
--- a/server/test/glleaf-page.test.ts
+++ b/server/test/glleaf-page.test.ts
@@ -0,0 +1,52 @@
+// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
+// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
+// OT3-1510 (UA1 step 3): a WebGL2 boot starts the engine's fast uniform leaf, ?glleaf=0 keeps
+// OSG's walk. The leaf is a cull visitor prototype that main() clones when it makes the viewer,
+// so the call must run from Module.onRuntimeInitialized (omwRendererEngineReady), never later.
+import test from 'node:test';
+import assert from 'node:assert/strict';
+import { existsSync, readFileSync } from 'node:fs';
+import { pageFn } from './pagecut';
+
+const indexUrl = new URL('../../play/index.html', import.meta.url);
+const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
+const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
+type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
+
+const leaf = (): Any => {
+  const src = pageFn(html, 'omwGlLeafStart');
+  assert.ok(src, 'omwGlLeafStart is missing from play/index.html');
+  return new Function(`${src}; return omwGlLeafStart;`)();
+};
+
+test('omwGlLeafStart: on for WebGL2, off by ?glleaf=0 or the flag, never on a WebGPU boot', opts, () => {
+  const f = leaf();
+  let calls = 0;
+  const M = { _omw_gl_fastleaf_start: () => { calls++; return 1; } };
+  assert.equal(f(M, null, '?nomw', undefined), 'on');
+  assert.equal(f(M, { chosen: 'webgl2' }, '', undefined), 'on');
+  assert.equal(calls, 2);
+  assert.equal(f(M, { chosen: 'webgpu' }, '', undefined), 'webgpu');
+  assert.equal(f(M, null, '?nomw&glleaf=0', undefined), 'off');
+  assert.equal(f(M, null, '?glleaf=0&x=1', undefined), 'off');
+  assert.equal(f(M, null, '?glleaf=01', undefined), 'on', 'only the exact value turns it off');
+  assert.equal(f(M, null, '', false), 'off');
+  assert.equal(calls, 3, 'off and webgpu never call the engine');
+  assert.equal(f({}, null, '', undefined), 'absent');
+  assert.equal(f({ _omw_gl_fastleaf_start: () => 0 }, null, '', undefined), 'refused');
+  assert.equal(f({ _omw_gl_fastleaf_start: () => { throw new Error('x'); } }, null, '', undefined), 'threw');
+});
+
+test('the leaf starts from omwRendererEngineReady, on both WebGL2 exits, before main()', opts, () => {
+  const ready = /window\.omwRendererEngineReady = function\(M\)\{([\s\S]*?)\n   \};/.exec(html);
+  assert.ok(ready, 'omwRendererEngineReady not found');
+  const body = ready[1]!;
+  assert.match(body, /omwGlLeafStart\(M, r, location\.search, window\.__omwGlLeaf\)/);
+  assert.match(body, /if \(!r \|\| r\.chosen !== 'webgpu'\) \{ glLeaf\(\); return; \}/);
+  assert.match(body, /r\.reason = 'engine-without-webgpu';[\s\S]*?glLeaf\(\);\s*return;/);
+  assert.ok(body.indexOf('glLeaf()') < body.indexOf('_omw_webgpu_start()'), 'never after WebGPU starts');
+  // onRuntimeInitialized runs before emscripten's callMain: that is where the viewer is made.
+  const init = html.indexOf('onRuntimeInitialized: function(){');
+  assert.ok(init > 0 && html.indexOf('omwRendererEngineReady(Module)', init) > init);
+  assert.equal((html.match(/_omw_gl_fastleaf_start\(/g) || []).length, 1, 'one caller');
+});
```

</details>
