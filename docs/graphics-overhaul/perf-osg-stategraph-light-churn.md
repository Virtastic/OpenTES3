# The cull rebuilds part of OSG's StateGraph every frame, because the light-list StateSets are new each frame

> **Rebuild (pass 328): obsolete, steps 1 to 3.** SG1 has landed; what remains goes with the draws. A group's lights are written only when their choice changes.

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

## Ready-to-apply diff (pass 100, OT3-1513): SG1

**Exact; applies cleanly, not compiled.** Generated by editing copies of the six files at `c6fddb68c` and `diff -u`
against the originals; `git apply --check` passes against a clean `git archive HEAD` copy of them. Not compiled:
the host has no GL headers for OSG, and the toolchain image is off limits during a sweep, so the first compile is the
bake. **Not applied: notes only.**

Files: `openmw/components/sceneutil/lightmanager.{hpp,cpp}`, `openmw/components/settings/categories/shaders.hpp`,
`openmw/files/settings-default.cfg`, `openmw/apps/openmw/mwrender/renderingmanager.cpp`, `play/index.html`.

What it does (the pass 53 spec, simplified where the code allowed):
- One cache, two keys. `mLightListStateSetCache` now holds a `LightSetEntry` (StateSet, LightBuffer uniform,
  `PointLightCount` uniform, `mBuiltFrame`, `mLastUsed`). Legacy key: OT3-1049's view bits + ids, cleared every
  `update()`, exactly today's behaviour. Stable key: camera pointer bits, view slot, ids.
- No `builtView` field: the view slot is in the key, so `mBuiltFrame != frameNum` alone decides the in-place rewrite.
  The light list's length is fixed per key (the ids are in it), so no stale tail elements and `PointLightCount` is
  rewritten only for its modified count.
- `viewSlot(camera, view)`: index of this view among the camera's views this frame (`mViewSlots`, cleared in
  `update()`). A second view of one camera in one frame gets slot 1: OT3-1049's guarantee holds.
- `update()`: stable mode drops entries unused for more than 8 frames; legacy mode clears as today.
- The caller passes `cv->getCurrentCamera()`; the new parameter defaults to `nullptr`, which takes the legacy key, so
  any other caller is unchanged.
- `LightSettings::mStableLightSets` defaults to `false` (the editor and `components_tests` keep the per-frame
  cache); `RenderingManager` passes `[Shaders] web stable light sets` (default `true`). `?lightsets=0` in
  `play/index.html` writes it false for one boot (the A/B base), as `?dither`.
- TEST_HOOKS stats: `__omwLightStats.newSets` = StateSets allocated since the last publish (target ~0 in a still
  view with the switch on). `stateSets` keeps its field; in stable mode it is the live entry count, not the frame's.

Still owed with the change (not in the diff): the host test of the cache (two cameras, two views of one camera in a
frame, eviction after 8 frames); it needs an OSG host build, so the cheapest first proof is the bake plus the parity
list above (s989/s990 image diff 0 against `lightsets=0`, the OT3-1049 water view, s1545/s1546, the WebGPU block sum).

```diff
--- a/openmw/components/sceneutil/lightmanager.hpp
+++ b/openmw/components/sceneutil/lightmanager.hpp
@@ -167,6 +167,9 @@
         float mLightRadiusMultiplier = 1;
         osg::Vec3i mClusteredGridSize = { 16, 8, 24 };
         int mClusteredWorkGroupSize = 512;
+        // OT3-1513 (SG1): keep the light-list StateSets across frames ([Shaders] web stable light sets).
+        // Off here so the editor and the unit tests keep the per-frame cache; the game passes the setting.
+        bool mStableLightSets = false;
     };
 
     class LightManagerCullCallback;
@@ -215,8 +218,8 @@
         const std::vector<LightSourceViewBound>& getLightsInViewSpace(
             osgUtil::CullVisitor* cv, const osg::RefMatrix* viewMatrix, size_t frameNum);
 
-        osg::ref_ptr<osg::StateSet> getLightListStateSet(
-            const LightList& lightList, size_t frameNum, const osg::RefMatrix* viewMatrix);
+        osg::ref_ptr<osg::StateSet> getLightListStateSet(const LightList& lightList, size_t frameNum,
+            const osg::RefMatrix* viewMatrix, const osg::Camera* camera = nullptr);
 
         void setSunlight(osg::ref_ptr<osg::Light> sun);
         osg::ref_ptr<osg::Light> getSunlight();
@@ -257,6 +260,9 @@
 
         void setMaxLights(int value);
 
+        // OT3-1513: the index of `view` among the views `camera` was culled with this frame (0 for the first).
+        int viewSlot(const osg::Camera* camera, const osg::Matrix& view);
+
         Resource::ResourceSystem* mResourceSystem;
 
         std::vector<LightSourceTransform> mLights;
@@ -271,7 +277,21 @@
         // never skip the 1KB re-upload either. Objects in one room overwhelmingly share a light
         // list, so a hit here removes both costs at once. Keyed on the light-source ids, which
         // are what actually determine the contents. Cleared every frame in update().
-        std::map<std::vector<int>, osg::ref_ptr<osg::StateSet>> mLightListStateSetCache;
+        // OT3-1513 (SG1): with mStableLightSets the key is (camera, view slot, light ids) instead and an entry
+        // lives across frames: its first use in a frame rewrites the uniforms in place (mBuiltFrame), so the
+        // StateSet's address, and the cull's StateGraph subtree under it, stay put. Dropped after 8 unused frames.
+        struct LightSetEntry
+        {
+            osg::ref_ptr<osg::StateSet> mStateSet;
+            osg::ref_ptr<osg::Uniform> mData, mCount;
+            size_t mBuiltFrame = ~size_t(0);
+            size_t mLastUsed = 0;
+        };
+        std::map<std::vector<int>, LightSetEntry> mLightListStateSetCache;
+        bool mStableLightSets = false;
+        // OT3-1513: this frame's (camera, view) pairs in cull order, for viewSlot(). Cleared in update().
+        std::vector<std::pair<const osg::Camera*, osg::Matrix>> mViewSlots;
+        size_t mLightSetsNew = 0; // StateSets allocated since the last __omwLightStats publish
 
         size_t mLightingMask;
 
--- a/openmw/components/sceneutil/lightmanager.cpp
+++ b/openmw/components/sceneutil/lightmanager.cpp
@@ -4,6 +4,7 @@
 #include "lightcut.hpp"
 
 #include <algorithm>
+#include <cstdint>
 #include <cstring>
 
 #include <osgUtil/CullVisitor>
@@ -81,6 +82,22 @@
         return std::memcmp(a.ptr(), b.ptr(), 16 * sizeof(osg::Matrix::value_type)) == 0;
     }
 
+    // OT3-1513 (SG1): the stable cache key: the cull's camera (pointer bits), its view slot this frame, then the
+    // light-source ids in list order. No view-matrix bits, so a moving camera keeps its entries.
+    std::vector<int> stableLightSetKey(
+        const osg::Camera* camera, int slot, const SceneUtil::LightManager::LightList& list)
+    {
+        const auto bits = reinterpret_cast<std::uintptr_t>(camera);
+        constexpr std::size_t ptrInts = (sizeof(bits) + sizeof(int) - 1) / sizeof(int);
+        std::vector<int> key(ptrInts + 1, 0);
+        std::memcpy(key.data(), &bits, sizeof(bits));
+        key[ptrInts] = slot;
+        key.reserve(ptrInts + 1 + list.size());
+        for (const auto* bound : list)
+            key.push_back(bound->mLightSource->getId());
+        return key;
+    }
+
 #if defined(__EMSCRIPTEN__) && defined(OMW_TEST_HOOKS)
     // OT3-1071: window.__omwLightStats, read per frame by the draw-up scenarios (drawup.mjs
     // FRAME_STATE). OT3-1105: TEST builds only (OMW_TEST_HOOKS, configure-openmw.sh); a release
@@ -451,6 +468,7 @@
         getOrCreateStateSet()->addUniform(new osg::Uniform("PointLightCount", 0));
 
         updateSettings(settings.mLightRadiusMultiplier, settings.mMaximumLightDistance, settings.mLightFadeStart);
+        mStableLightSets = settings.mStableLightSets;
     }
 
     LightManager::LightManager(const LightManager& copy, const osg::CopyOp& copyop)
@@ -466,6 +484,7 @@
         , mSupportsClustered(copy.mSupportsClustered)
         , mPPLightBuffer(copy.mPPLightBuffer)
     {
+        mStableLightSets = copy.mStableLightSets;
     }
 
     bool LightManager::getClusteredLighting() const
@@ -579,20 +598,51 @@
                     s.maxLights = $6;
                     s.stateSets = $7;
                     s.frame = $8;
+                    s.newSets = $9;
                     globalThis.__omwLightStats = s;
                 },
                 sWebLightStats.mLists, sWebLightStats.mLit, sWebLightStats.mOverflow, sWebLightStats.mChanged,
                 sWebLightStats.mRepicks, static_cast<double>(sWebLightStats.mMaxCandidates),
                 static_cast<double>(getMaxLights()), static_cast<double>(mLightListStateSetCache.size()),
-                static_cast<double>(frameNum));
+                static_cast<double>(frameNum), static_cast<double>(mLightSetsNew));
             sWebLightStats.mMaxCandidates = 0;
+            mLightSetsNew = 0;
         }
 #endif
+        mViewSlots.clear();
+        if (mStableLightSets)
+        {
+            // OT3-1513 (SG1): entries are rewritten on their first use in a frame; drop only the ones
+            // unused for 8 frames (a light list gone, a camera gone).
+            for (auto it = mLightListStateSetCache.begin(); it != mLightListStateSetCache.end();)
+            {
+                if (frameNum > it->second.mLastUsed + 8)
+                    it = mLightListStateSetCache.erase(it);
+                else
+                    ++it;
+            }
+            return;
+        }
         // The cached StateSets hold this frame's light positions/colours in view space, so they
         // are only valid for the frame that built them.
         mLightListStateSetCache.clear();
     }
 
+    int LightManager::viewSlot(const osg::Camera* camera, const osg::Matrix& view)
+    {
+        int slot = 0;
+        for (const auto& [seenCamera, seenView] : mViewSlots)
+        {
+            if (seenCamera != camera)
+                continue;
+            if (sameView(seenView, view))
+                return slot;
+            ++slot;
+        }
+        mViewSlots.emplace_back(camera, view);
+        return slot;
+    }
+
     void LightManager::addLight(LightSource* lightSource, const osg::Matrixf& worldMat, size_t frameNum)
     {
         LightSourceTransform l;
@@ -615,7 +665,7 @@
     }
 
     osg::ref_ptr<osg::StateSet> LightManager::getLightListStateSet(
-        const LightList& lightList, size_t frameNum, const osg::RefMatrix* viewMatrix)
+        const LightList& lightList, size_t frameNum, const osg::RefMatrix* viewMatrix, const osg::Camera* camera)
     {
         // Cache hit? The light list determines the contents entirely, so two objects lit by the
         // same lamps get the same StateSet object -- which also means osg::State sees the SAME
@@ -625,14 +675,27 @@
         // key starts with the view (as raw bits). Keyed by the ids alone, a camera with another view
         // (the interior water reflection, the local map) got the main view's positions; refraction
         // shares the main view's matrix and still shares its StateSets.
-        std::vector<int> key = lightListStateSetKey(*viewMatrix, lightList);
-
-        auto cached = mLightListStateSetCache.find(key);
-        if (cached != mLightListStateSetCache.end())
-            return cached->second;
-
-        osg::ref_ptr<osg::StateSet> stateset = new osg::StateSet;
-        osg::ref_ptr<osg::Uniform> data = generateLightBufferUniform();
+        // OT3-1513 (SG1): with stable light sets, keyed by (camera, view slot, ids) and kept across frames; the
+        // first use in a frame rewrites the same uniforms in place (setElement/set bump their modified counts,
+        // so GL re-sends them and WebGPU's value tokens change). A second view of one camera in one frame gets
+        // its own slot, so OT3-1049's guarantee holds.
+        const bool stable = mStableLightSets && camera;
+        std::vector<int> key = stable ? stableLightSetKey(camera, viewSlot(camera, *viewMatrix), lightList)
+                                      : lightListStateSetKey(*viewMatrix, lightList);
+
+        LightSetEntry& entry = mLightListStateSetCache[std::move(key)];
+        entry.mLastUsed = frameNum;
+        if (entry.mStateSet && entry.mBuiltFrame == frameNum)
+            return entry.mStateSet;
+        if (!entry.mStateSet)
+        {
+            entry.mStateSet = new osg::StateSet;
+            entry.mData = generateLightBufferUniform();
+            entry.mCount = new osg::Uniform("PointLightCount", static_cast<int>(lightList.size()));
+            entry.mStateSet->addUniform(entry.mData);
+            entry.mStateSet->addUniform(entry.mCount);
+            ++mLightSetsNew;
+        }
 
         for (size_t i = 0; i < lightList.size(); ++i)
         {
@@ -646,14 +709,11 @@
                 light->getQuadraticAttenuation(),
                 lightList[i]->mLightSource->getRadius() * mPointLightRadiusMultiplier);
 
-            data->setElement(static_cast<unsigned int>(i), lightMat);
+            entry.mData->setElement(static_cast<unsigned int>(i), lightMat);
         }
-
-        stateset->addUniform(data);
-        stateset->addUniform(new osg::Uniform("PointLightCount", static_cast<int>(lightList.size())));
-
-        mLightListStateSetCache.emplace(std::move(key), stateset);
-        return stateset;
+        entry.mCount->set(static_cast<int>(lightList.size()));
+        entry.mBuiltFrame = frameNum;
+        return entry.mStateSet;
     }
 
     const std::vector<LightManager::LightSourceViewBound>& LightManager::getLightsInViewSpace(
@@ -888,7 +948,8 @@
 
         if (!mLightList.empty())
         {
-            cv->pushStateSet(mLightManager->getLightListStateSet(mLightList, mLastFrameNumber, viewMatrix));
+            cv->pushStateSet(
+                mLightManager->getLightListStateSet(mLightList, mLastFrameNumber, viewMatrix, cv->getCurrentCamera()));
             return true;
         }
         return false;
--- a/openmw/components/settings/categories/shaders.hpp
+++ b/openmw/components/settings/categories/shaders.hpp
@@ -49,6 +49,7 @@
             "weather particle occlusion small feature culling pixel size" };
         // OT3-1104 (web build): half an 8-bit step of noise on the scene write (lib/util/dither.glsl).
         SettingValue<bool> mWebSceneDither{ mIndex, "Shaders", "web scene dither" };
+        SettingValue<bool> mWebStableLightSets{ mIndex, "Shaders", "web stable light sets" };
     };
 }
 
--- a/openmw/files/settings-default.cfg
+++ b/openmw/files/settings-default.cfg
@@ -552,6 +552,13 @@
 # play/index.html ?dither=0 turns it off for one boot (the A/B's base). Unused on desktop.
 web scene dither = true
 
+# (Web build) OT3-1513: keep each light list's StateSet (the LightBuffer and PointLightCount uniforms an object
+# is lit by) across frames, keyed by camera, view and lamps, and rewrite its values in place each frame. The
+# values are the same as rebuilding it; only the object stays, so the cull's state graph is not rebuilt and
+# freed every frame (about 1 ms a frame in towns). false = a fresh StateSet per light list per frame (the
+# rollback). Read at startup. play/index.html ?lightsets=0 turns it off for one boot.
+web stable light sets = true
+
 [Input]
 
 # Capture control of the cursor prevent movement outside the window.
--- a/openmw/apps/openmw/mwrender/renderingmanager.cpp
+++ b/openmw/apps/openmw/mwrender/renderingmanager.cpp
@@ -210,6 +210,7 @@
                 .mMaximumLightDistance = Settings::shaders().mMaximumLightDistance,
                 .mLightFadeStart = Settings::shaders().mLightFadeStart,
                 .mLightRadiusMultiplier = Settings::shaders().mLightRadiusMultiplier,
+                .mStableLightSets = Settings::shaders().mWebStableLightSets,
             },
             resourceSystem);
 
--- a/play/index.html
+++ b/play/index.html
@@ -3578,6 +3578,9 @@
            // ?dither=1 writes the default explicitly. On WebGPU it switches only the gamma pass's half: the
            // scene modules are baked with the dither on (permutations.mjs GLOBAL_DEFINES).
            (/[?&]dither=([01])(?:&|$)/.test(location.search) ? 'web scene dither = ' + (RegExp.$1 === '1' ? 'true' : 'false') + '\n' : '') +
+           // OT3-1513 (QA only, as ?dither): ?lightsets=0 builds a fresh light-list StateSet per frame for one
+           // boot (the A/B's base); ?lightsets=1 writes the default explicitly.
+           (/[?&]lightsets=([01])(?:&|$)/.test(location.search) ? 'web stable light sets = ' + (RegExp.$1 === '1' ? 'true' : 'false') + '\n' : '') +
            // max lights: the point lights one object (a terrain chunk, a merged object-paging chunk, a
            // mesh) is lit by; the nearest by radius/distance win when more reach it
            // (lightmanager.cpp LightListCallback). OT3-1045 (OT3-1032, "dark to light"): 16 was not
```

## OSG patch spec (pass 54)

The OSG-side change here (FL1 / SG2 / UA1 option b) is specified, with the one-go staging into `deps/wasm64` and
`openmw-builder64:1`, in `perf-osg-patch-bundle-fl1-sg2-ua1b.md`.
