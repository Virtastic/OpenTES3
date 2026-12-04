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
