# The cull rebuilds part of OSG's StateGraph every frame, because the light-list StateSets are new each frame

Pass 48 (2026-12-04). This note is run-free. It uses the Dec 1 frame profiles in
`~/opentes3-work/logs/wg10-2-webgpu-sky/*.cpuprofile`, with wasm names from `wgbeat10`'s `openmw.js.symbols`
(caller and callee time per function, from the profile's call tree), and the OSG and OpenMW code. Times are per
frame (webgl2 126 and 112 frames, webgpu 120 and 97). Priority **P1** for SG1. It is the same on both renderers.

## What we have now

| per frame (ms) | webgl2 street | webgl2 east-up | webgpu street | webgpu east-up |
|---|---|---|---|---|
| `StateGraph::find_or_insert`, self | 0.57 | 0.66 | 0.55 | 0.80 |
| `StateGraph::clean` (recursive), self | 0.40 | 0.46 | 0.49 | 0.50 |
| `StateGraph::prune`, incl (of which the `std::map` erase of empty children) | 0.63 (0.49) | 0.69 (0.56) | 0.55 (0.41) | 0.73 (0.53) |
| `StateGraph::addLeaf`, incl (of which `vector<ref_ptr<RenderLeaf>>` growth) | 0.35 (0.21) | 0.46 (0.31) | 0.39 (0.21) | 0.55 (0.25) |
| `~StateGraph` (nodes freed) | ~0.2 | ~0.2 | 0.22 | ~0.2 |
| `getLightListStateSet` (a new StateSet and two Uniforms per light list) | 0.20 | ~0.2 | 0.22 | ~0.2 |
| **total** | **~2.1** | **~2.4** | **~2.1** | **~2.7** |

- Pass 47 counted only `find_or_insert` and `clean` (1.0-1.1 ms). With `prune`, `addLeaf`, the destructor and the
  light StateSets it is **2.1-2.7 ms of the cull**, 7-9% of a ~30 ms frame. Cull itself is 7.5-7.8 ms.
- (The growth row shows as `vector<ref_ptr<LocalMapRenderToTexture>>::push_back`: identical code folding merged
  it with `vector<ref_ptr<RenderLeaf>>`'s.)
- **How OSG keeps the graph.** `SceneView::cullStage` (`deps/src/osg/src/osgUtil/SceneView.cpp` ~848) calls
  `rendergraph->clean()` at the start, which empties every node's leaves but keeps the tree, "to reuse the
  structure on the rendergraph in the next frame". At the end it calls `prune()`, which erases each child that
  got no leaf this frame. Each node's children are a `std::map<const StateSet*, ref_ptr<StateGraph>>`, so
  `find_or_insert` is a red-black tree search keyed by the StateSet's address.
- **Why the reuse fails.** `LightListCallback::pushLightState` pushes the object's light-list StateSet *above*
  the object's own StateSets. `LightManager::getLightListStateSet`
  (`openmw/components/sceneutil/lightmanager.cpp` ~617) makes a **new** `osg::StateSet` and Uniforms for each
  distinct light list. `LightManager::update` clears the cache every frame (~593), and OT3-1049 put the view
  matrix's bits in the key. So every lit object's StateGraph path has a new address at the light level every
  frame:
  - `find_or_insert` misses and builds a new subtree below it, and each new node's leaf vector grows from zero
    (`addLeaf`'s growth row).
  - At the end of the cull, `prune` erases last frame's subtree and frees it (the map erase and
    `~StateGraph` rows).
  - The structure OSG meant to keep is rebuilt every frame for every lit object.
- The engine is single-threaded (`engine.cpp`: `setThreadingModel(SingleThreaded)`), so no draw of frame N runs
  while frame N+1 is culled. That is what makes SG1 safe.

## The improvement

- **SG1 (P1): stable light-list StateSets.**
  - Keep `mLightListStateSetCache` across frames, keyed by (the cull's camera, the light ids) rather than by the
    view matrix's bits.
  - Each frame, the first use of an entry rewrites its Uniform values in place (`setElement` on the light
    buffer, `set` on `PointLightCount`; both bump the modified count, so GL re-sends them and WebGPU's tokens
    see the change).
  - An entry not used for some frames (say 8) is dropped.
  - Keep OT3-1049's guarantee: if one camera culls twice in a frame with another view, the second view gets its
    own entry (a per-frame view slot in the key), never the first view's positions.
  - The StateSet addresses are then stable, so the StateGraph subtrees under them stay. `find_or_insert` hits,
    there is no new node, no leaf vector growth, no prune erase or destructor, and no StateSet or Uniform
    allocation per light list.
  - Expected: **about 1.0-1.4 ms a frame on both renderers** (the erase, destructor, growth and light rows, plus
    part of the search). It is code in `openmw/components/sceneutil`, with no OSG patch and no builder rebuild.
  - Effort: 1-2 days, plus a host test of the cache (camera keying, the in-place rewrite, eviction, two views
    in a frame). Rebake: the engine.
- **SG2 (P2, after SG1, needs the OSG patch path): a flat child list.** `ChildList` as a small vector searched
  linearly (most nodes have one to four children), switching to a hash map above about 16. That makes
  `find_or_insert` and the `clean`/`prune` walks contiguous.
  - Expected: a further 0.3-0.5 ms. It changes an OSG header, so it is a `wasm-build/patches` change and needs
    the builder rebuild that RC1 just did (`perf-osg-refcount-mutex-stale-builder.md`) done again.
  - Bundle it with UA1 option b (`perf-webgl2-uniform-apply-walk.md`) if that path is chosen.
- **SG3 (P3): clean only what was used.** Every StateGraph with leaves is already in a RenderBin's
  `_stateGraphList`. Clearing those nodes' leaves before the bins reset replaces the whole-tree `clean`
  recursion (0.4-0.5 ms). Prune could then run every N frames instead of every frame: an empty node is never
  drawn, because bins list only nodes with leaves.
  - Risk: an empty node keeps a raw `const StateSet*` (`OSGUTIL_RENDERBACKEND_USE_REF_PTR` is not defined), and
    its `_dynamic` was computed from the StateSet it was made for. After SG1 those StateSets live long, but a
    deferred prune must still not outlive them. Measure after SG1 first.

## Measurement plan

1. Under TEST_HOOKS, count per frame: StateGraph nodes made, nodes freed by `prune`, `find_or_insert` misses,
   light-list StateSets made, and cache hits. Today "nodes made" should be about "nodes freed" and in the
   hundreds. After SG1 both should be near zero in a still view.
2. Do the same frame-profile run as Dec 1 (`wasm-build/frame-profile.mjs`, both renderers, the same views)
   before and after. Pass: the table's total drops by at least 1 ms on both renderers, and `getLightListStateSet`
   no longer calls `StateSet::StateSet`.
3. s989 visual parity on both renderers, plus an OT3-1049 view (the interior water reflection) and a light-heavy
   scene (Balmora at night): lights must not lag a frame or swap between objects.

## Risks and costs

- Browser: none. CPU-only, and memory goes down (no per-frame allocation churn).
- Multiplayer: none (render only). The peer is native and does not draw.
- The real risk is a light StateSet showing another view's or another frame's positions. The camera key, the
  per-frame rewrite and the s989/OT3-1049 checks cover it.
- Assets and licences: none. Engine rebake only for SG1; SG2 also needs the builder rebuild.
- It is cost-saving, so it is on for every tier and raises no budget question (`perf-budget.md`).

## Implementation spec (pass 53, OT3-1513): SG1

Code read at `9df2b86a9`. Files: `openmw/components/sceneutil/lightmanager.{hpp,cpp}`.
**Re-checked at `8e6edefa0` (pass 95).** `lightmanager.{hpp,cpp}` untouched since `9df2b86a9`; every line above holds
(`update` :559, `clear()` :593, `getLightListStateSet` :617, `pushLightState` :778, push :891, cache
`lightmanager.hpp:274`). New risk note from OT3-1538: `TransparencyUpdater` now pushes a fresh per-cull StateSet
with OVERRIDE `osg_FrontMaterial_*` uniforms (82dc48752) and `AlphaController` a per-instance diffuse uniform
(9f5cc2bc3). Their names never overlap the light uniforms (`LightBuffer`, `PointLightCount`), so a stable light
StateSet cannot mask them; but s1545/s1546 (the OT3-1538 proofs) join SG1's parity list, run with `lightsets=0`
and `=1` on the same bake, because a faded actor is exactly a leaf whose StateGraph path changes per frame.
- Today: `LightManager::update(size_t frameNum)` (`lightmanager.cpp:559`) ends with
  `mLightListStateSetCache.clear()` (:593). `LightManager::getLightListStateSet(lightList, frameNum, viewMatrix)`
  (:617) keys `std::map<std::vector<int>, ref_ptr<StateSet>> mLightListStateSetCache` (`lightmanager.hpp:274`)
  by `lightListStateSetKey(*viewMatrix, lightList)` (view-matrix bits + light ids, OT3-1049), and on a miss
  builds a new `StateSet`, `generateLightBufferUniform()` and a new `PointLightCount` uniform (:635-655). The
  caller is `LightListCallback::pushLightState` (:778), `cv->pushStateSet(...)` at :891.

**The change.**
1. New cache type in `lightmanager.hpp`:
   `struct LightSetEntry { osg::ref_ptr<osg::StateSet> stateSet; osg::ref_ptr<osg::Uniform> data, count;
   size_t builtFrame = ~0; std::uint32_t builtView = ~0u; size_t lastUsed = 0; };` and
   `std::map<std::vector<int>, LightSetEntry> mLightSetCache;` keyed by **(camera pointer, view slot, light
   ids)**. The camera is `cv->getCurrentCamera()` (pass it down: add an `const osg::Camera*` parameter to
   `getLightListStateSet`; the one caller has `cv`). The view slot is a per-frame counter per camera bumped when
   the same camera's `viewMatrix` differs from the one it had earlier in this frame (keep
   `std::map<const osg::Camera*, std::pair<osg::Matrixf, std::uint32_t>> mViewSlot`, reset in `update`). This
   keeps OT3-1049's guarantee: a second view of one camera in one frame never shares the first view's entry.
2. `getLightListStateSet`: find or create the entry; if `builtFrame != frameNum || builtView != slot`, rewrite
   in place: the same loop as today into `data->setElement(i, lightMat)`, and **also zero/rewrite elements
   `[lightList.size(), previous size)`** is not needed because `PointLightCount` bounds the shader loop, but set
   `count->set(int(lightList.size()))`. `setElement` and `set` bump the modified count, so GL re-sends and
   WebGPU's value tokens change. Set `builtFrame`, `builtView`, `lastUsed = frameNum`.
3. `update(frameNum)`: replace `clear()` by eviction of entries with `frameNum - lastUsed > 8`; keep the
   `__omwLightStats` `stateSets` field (now: entries rebuilt this frame + total size, add `s.cacheSize`).
4. Guard: if the entry's StateSet is referenced by something that outlives the frame other than the StateGraph
   (`referenceCount() > 2` after the cull is fine; no action), nothing else changes.
5. Rollback switch: a setting `[Shaders] web stable light sets = true` (`openmw/files/settings-default.cfg` +
   `components/settings/categories/shaders.hpp`), read once in the `LightManager` constructor; false = today's
   per-frame clear and fresh StateSets. Page QA override `?lightsets=0` writes it false in `play/index.html`'s
   settings block.

**Parity check.** The uniform values per object per frame are identical to today's (the same loop computes
them); only object identity changes. Checks: (a) host test `openmw/components` style or a new
`wasm-build/lightcut-hosttest` case: two cameras, one camera with two views in a frame, a light list that shrinks,
eviction after 8 frames; (b) s989/s990 both renderers, image diff max 0 against `lightsets=0` on the same bake;
(c) an OT3-1049 view (interior water reflection, the scenario that proved OT3-1049) and Balmora at night with
moving lights: no lag, no swap. On WebGPU the osg-bench block sum (`OMW_WGPU_BLOCK_SUM`) must match.

**Measurement.** TEST_HOOKS counters per frame: StateGraph nodes created (count in `RecordingCullVisitor` /
a `GlCullVisitor` hook or via `StateGraph::find_or_insert` misses in a debug OSG), light StateSets built, cache
hits. Then `wasm-build/frame-profile.mjs` both renderers, Dec 1 views. Target: the table's total down >= 1.0 ms
on both renderers, `getLightListStateSet` no longer calls `StateSet::StateSet`, nodes made ~0 in a still view.

**Risks.** A StateSet reused by a camera culled at a different `frameNum` granularity (local map RTT renders
some frames only: it gets its own camera key, rebuilt on first use each frame, fine). Memory: entries x 1 KB
uniform, evicted after 8 frames. The WebGPU keep path (OT3-1029) keys kept draws by StateSet/uniform identity and
modified counts: stable identity raises keep hits, which is intended; the block-sum check covers it. Effort 1-2
days. Engine rebake only.

## OSG patch spec (pass 54)

The OSG-side change here (FL1 / SG2 / UA1 option b) is specified, with the one-go staging into `deps/wasm64` and
`openmw-builder64:1`, in `perf-osg-patch-bundle-fl1-sg2-ua1b.md`.
