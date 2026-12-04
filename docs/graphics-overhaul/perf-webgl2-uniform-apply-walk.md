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
