# One OSG patch, one builder rebuild: FL1, SG2 and UA1 option b

Area: performance (OSG). Tickets: OT3-1505 (FL1), OT3-1513 (SG2, after SG1), OT3-1510 (UA1 option b). Priority
**P2** (FL1 0.4 ms both renderers; SG2 0.3-0.5 ms; UA1-b only if option a is not taken). Written in research pass
54 (2026-12-04), read-only. Notes only: nothing here is applied. Builds on `perf-ico-flush-deleted-gl-objects.md`,
`perf-osg-stategraph-light-churn.md`, `perf-webgl2-uniform-apply-walk.md` and `perf-osg-refcount-mutex-stale-builder.md`.

## How OSG reaches the engine today (checked 2026-12-04)

- Source: `deps/src/osg` (gitignored; OpenSceneGraph-3.6.5, upstream head `a827840`) with
  `wasm-build/patches/osg-emscripten.patch` applied as an uncommitted working-tree diff (15 files). The working
  tree equals the patch (same files, same hunks; `git diff` orders two `ViewerBase.cpp` hunks differently).
- Build: `wasm-build/build-deps.sh osg` -> `build_osg` (`:270`) -> `wasm-build/build-osg.sh` (configures
  GLES2+GLES3, `_OPENTHREADS_ATOMIC_USE_GCC_BUILTINS`, OT3-1162) installs into `deps/wasm64`.
- Image: `Dockerfile.builder64` `COPY deps/wasm64 /build/deps/wasm64` (`:33`) and `COPY deps/src` (`:65`);
  `Dockerfile` builds the engine `FROM openmw-builder64:1` (`:17`). So an OSG change reaches players only
  through: patch -> `build-deps.sh osg` -> builder image -> engine bake.
- The coordinator rebuilt `openmw-builder64:1` on 2026-12-04 01:40 UTC (`cf9663efbbce`, the RC1 atomics; the old
  one is tagged `openmw-builder64:1-prev`). That rebuild carried no FL1/SG2/UA1-b, so they need one more.

## Staging all three in one go (the coordinator's steps; an agent writes only the patch and tests)

1. **Agent, in its worktree:** write the three changes as edits to a scratch copy of OSG
   (`cp -a deps/src/osg <wt>/../osg-scratch`, never the shared `deps/src/osg`), then regenerate the patch from the
   pristine upstream: `git -C osg-scratch diff > <wt>/wasm-build/patches/osg-emscripten.patch`. One patch file
   stays the rule (build-osg.sh and its header name exactly one). Commit per ticket only if each hunk set is
   separable; otherwise one commit `CL (OT3-1505, OT3-1513, OT3-1510): ...`.
2. **Agent, host tests:** a native OSG build is not needed. Add to `wasm-build/webgpu/test/` (the host test
   harness that already links OSG headers for `wg_leaf_test.cpp`) the logic tests below, plus a
   `server/test` text test that the patch contains each hunk (the pattern of the OT3-1162 build-osg.sh check).
3. **Coordinator, after cherry-pick, memory guard first (`free -g`):**
   ```
   cd deps/src/osg && git checkout -- . && git apply ../../../wasm-build/patches/osg-emscripten.patch
   flock /tmp/omw-build.lock docker run --rm -v $PWD:/build -e ROOT=/build -e EM_LIBEXEC=/emsdk/upstream/emscripten \
     -e OMW_WASM64=1 -e JOBS=10 emscripten/emsdk:6.0.1 bash /build/wasm-build/build-deps.sh osg
   docker tag openmw-builder64:1 openmw-builder64:1-prev
   flock /tmp/omw-build.lock docker build -t openmw-builder64:1 -f Dockerfile.builder64 --build-arg HOST_REPO_DIR=$PWD .
   ```
   then the normal engine bake (`morrowind:test`, `BUILD_JOBS=16`). The peer is untouched: the native sim
   peer links Ubuntu's `libopenscenegraph-dev` (`server/Dockerfile.simpeer:27`), not this OSG. `-prev` is overwritten by this step, so first confirm
   `cf9663efbbce` is the one being kept (it is today's).
4. **Rollback:** `docker tag openmw-builder64:1-prev openmw-builder64:1` plus the previous patch from git
   (`git show HEAD~1:wasm-build/patches/osg-emscripten.patch`), re-apply, `build-deps.sh osg`. Each change below
   also has a runtime or compile-time off switch so a bad one does not force the image rollback.

## FL1 (OT3-1505): skip the flush walk when nothing is orphaned

- `src/osg/BufferObject.cpp` `GLBufferObjectSet::orphan` (`:785-798`): after `push_back`, set a manager flag
  `_parent->_pendingFlush = true` (an `OpenThreads::Atomic` or `std::atomic<bool>` member added to
  `GLBufferObjectManager` in `include/osg/BufferObject` beside `_numOrphanedGLBufferObjects` `:390`).
- `GLBufferObjectManager::flushDeletedGLObjects` (`:978-988`): at the top,
  `if (!_pendingFlush.exchange(false) && _numOrphanedGLBufferObjects == 0) return;`. If the walk runs out of
  `availableTime` before the last set, set the flag again so the next frame continues.
- Also set the flag on the two other paths that fill `_orphanedGLBufferObjects` directly:
  `handlePendingOrphandedGLBufferObjects` (`:346`, push at `:360`; it runs inside the flush, so keep the flag set
  when it moved anything) and the flush-all loop at `:390-398` (`deleteAllGLBufferObjects`/`flushAll`). These three
  pushes (`:360`, `:398`, `:797`) are the whole list. A missed path only frees GL buffers later; never a crash.
- Off switch: `#ifndef OSG_WEB_FLUSH_ALWAYS` around the early return (define it in `build-osg.sh` to get stock
  behaviour back without editing the patch).
- Test: host logic test of the flag (orphan sets it; flush clears it; a partial flush keeps it); s989/s990 plus a
  cell-crossing walk (s1284) with `uniformKiB`/`arenaMiB` and GPU memory flat against the previous bake.
- Target: `GLBufferObjectManager::flushDeletedGLObjects` self time from 0.37-0.46 ms to under 0.05 ms in a static
  scene (Dec 1 profile method, `*.cpuprofile` with `openmw.js.symbols`), both renderers.

## SG2 (OT3-1513, after SG1 ships): a flat StateGraph child list

- `include/osgUtil/StateGraph` `ChildList` (`:46`, `std::map<const StateSet*, ref_ptr<StateGraph>>`): replace
  with a small vector of `std::pair<const osg::StateSet*, osg::ref_ptr<StateGraph>>` searched linearly, and
  `find_or_insert` (`:215-230`) appending; above 16 children keep a side `std::unordered_map` index.
- Everything that iterates it must still see `itr->first`/`itr->second`: OSG's own `clean`/`prune` (`:181`, `:200`)
  and OpenMW's `components/sceneutil/mwshadowtechnique.cpp:235-240` (uses `itr->second`, works unchanged with a
  vector of pairs). `components/sceneutil/shadowsbin.cpp:66-211` uses `find_or_insert` only. The WebGPU bridge
  (`wasm-build/webgpu/osg/osg_wgpu_bridge.cpp`) does not touch `_children`. `prune` erases while iterating:
  with a vector use erase-remove.
- Order: std::map iterated children in pointer order; a vector iterates in insertion order. Draw order comes
  from the RenderBin's sorted leaves, not this traversal, but `mwshadowtechnique`'s visitor and any
  order-dependent bin must be checked by the parity run below.
- Off switch: `#ifdef OSG_WEB_FLAT_CHILDLIST` around the new typedef (header change = rebuild to flip).
- Test: host test of find_or_insert/prune on 1, 4, 17 and 200 children; s989 frames bit-equal to SG1-only on
  the still views (renderer-ab's SSIM >= 0.999), both renderers.
- Target: a further 0.3-0.5 ms (StateGraph `find_or_insert`/`clean`/`prune` self time) after SG1.

## UA1 option b (OT3-1510): only if option a is not taken

- `include/osg/Program` `PerContextProgram` (`:263-380`): add `std::vector<GLint> _locationById` indexed by
  `Uniform::getNameID()`, filled in `linkProgram` (`src/osg/Program.cpp`) from `_uniformInfoMap` (`:379`); make
  `apply(const Uniform&)` (`:302`) use it instead of the `std::map::find`.
- `include/osg/State` `applyUniformList` (`:2087-...`): unchanged merge, but each `apply` is now an index. The
  per-location `_lastAppliedUniformList` stays as is (pass 53's correction).
- Pass 53's recommendation stands: option a (engine-side fast leaf, no builder rebuild) first. Put option b in
  this patch only if a has been rejected by then; otherwise leave it out and keep the patch to FL1 + SG2.
- Off switch: `OSG_WEB_UNIFORM_INDEX` define; the map path stays compiled.
- Target: the WebGL2 uniform walk from 3.6-4.4 ms to about 0.9-1.2 ms (pass 47's figure).

## Measurement and gate for the bundle

- s989/s990 on both renderers, same views, the new bake against the previous one: p50 down by the sum of the
  targets (FL1 0.4 + SG2 0.3-0.5 [+ UA1-b 2.5-3 on WebGL2]), p95 not up, no new console errors, `verify-images.sh`
  clean. Cost-saving everywhere, so on for every tier (`perf-budget.md` low = +0 is met).
- Risks: browser — none new (no GL calls added); MP — none (client only); build — a patch that does not apply
  stops `build-osg.sh`, which is the safe failure. Assets/licences: none (OSGPL changes, kept in our patch).
