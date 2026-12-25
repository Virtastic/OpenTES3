# One OSG patch, one builder rebuild: FL1, SG2 and UA1 option b

> **Rebuild (pass 328): obsolete, steps 1 to 3.** SG2 and UA1 b speed up a walk that the claimed draws no longer take. Do not start them for WebGPU.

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

> **Replaced on 25 December 2026** by a list of the sets with orphans, now in the patch file:
> `perf-ico-flush-deleted-gl-objects.md`, last section. Do not append the draft below.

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

### FL1 draft diff (pass 248): `~/opentes3-work/gfx-diffs-combined/fl1-osg.diff` (sha256 `8eabff04dcaa`)

- **What it changes** (OSG `a827840`, two files the current patch does not touch, so it appends cleanly to
  `wasm-build/patches/osg-emscripten.patch`; `git apply --check` on a clean OSG tree: ok, alone and appended):
  `include/osg/BufferObject`: `#include <atomic>`, `std::atomic<bool> _pendingFlush` in `GLBufferObjectManager`,
  public `notifyPendingOrphan()`. `src/osg/BufferObject.cpp`: ctor inits the flag; `GLBufferObjectSet::orphan`
  calls `_parent->notifyPendingOrphan()` after the pending push; `flushDeletedGLObjects` returns early when
  `!_pendingFlush.exchange(false) && _numOrphanedGLBufferObjects == 0`, and re-arms the flag when the set walk
  stops on `availableTime` before the last set. Both under `#ifndef OSG_WEB_FLUSH_ALWAYS`.
- **Design corrections against the section above:** only `orphan()` feeds the pending list; the other two pushes
  (`handlePendingOrphandedGLBufferObjects`, `deleteAllGLBufferObjects`) bump `_numOrphanedGLBufferObjects`
  themselves, which the early return already checks, so they need no flag. The real hole was the time-out: sets
  after the cut-off still hold uncounted *pending* orphans, so the flag is re-armed there (the design said "partial
  flush keeps it" for the wrong reason). Remaining cost: while orphans sit below the pool limit
  (`curr <= max`; OpenMW leaves max at 0, so not in practice) the walk still runs each frame, same as stock.
- **Static test draft:** `~/opentes3-work/gfx-diffs-combined/fl1-osgflushskip.test.ts` (`server/test/osgflushskip.test.ts`,
  `srcMatch` on the patch: member, setter, ctor init, flag set right after the orphan push, the guarded early return,
  the re-arm; skips when `wasm-build/` is absent). Checked on a scratch copy: fails on the current patch, passes with
  FL1 appended. Host syntax check: no error on the new symbols (the host GL stub cannot compile all of OSG; the
  real check is the emscripten build).
- **How a rebuild picks it up (not done; needs the maintainer's go and the build lock):**
  1. `cat fl1-osg.diff >> wasm-build/patches/osg-emscripten.patch` + the test, one commit `CL (OT3-1505): ...`.
  2. `deps/src/osg` already carries the old patch, and `fetch-deps.sh` applies the patch all-or-nothing with
     `--check` (it would print "already applied" and **silently skip FL1**). Apply `fl1-osg.diff` alone to
     `deps/src/osg` (`git -C deps/src/osg apply fl1-osg.diff`), or `git -C deps/src/osg checkout .` and re-apply the
     whole patch.
  3. `OMW_WASM64=1 wasm-build/build-deps.sh osg` in `emscripten/emsdk:6.0.1` (`build_osg` -> `build-osg.sh`;
     OSG only, about 10-20 min at JOBS=10, low RAM); restages `deps/wasm64/include/osg/BufferObject` + `libosg.a`.
  4. `docker build -t openmw-builder64:1 -f Dockerfile.builder64 ...` (it `COPY deps/wasm64`; tag the old one
     `:1-prev` first), then an engine rebake. The header changes `GLBufferObjectManager`'s layout, so the engine
     must be rebuilt against it, never relinked alone. The native peer does not use this patch: no tier2 rebuild.
  5. Proof: the FL1 bullet above (flush self time < 0.05 ms in a static scene; s989/s990/s1284 GPU memory flat).
     Rides with SG2 (and UA1-b if taken) in the same builder rebuild.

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

## Refresh 2026-12-09 (pass 244): rank 1 against OpenTES3 `fce9b5250`

- **Still none of the bundle is applied.** No commit on OpenTES3 names OT3-1507, 1510, 1513, 1514, 1506, 1503,
  1502 or 1505 outside this ticket's notes; OT3-1162 appears only in `docs/WEBGPU.md` round notes. The rank stands.
- **AU1 (OT3-1502) shrank.** `74c6331a1` (OT3-1166, 2026-12-04 21:52, after this note) makes
  `OpenALOutput::updateListener` send `alListenerfv` only when the listener moved past an epsilon, so a still
  listener no longer runs the glue's `AL.updateSourceSpace` walk. The walk still runs on every frame the listener
  moves or turns, which is most of play, so AU1's 0.4-0.9 ms is now a moving-frame figure and its idle-frame share
  is gone. Keep AU1 (glue side, playing sources only) but drop it below UA1/SG1/BR1 in the apply order; re-size it
  from the next s989 profile, walking, before spending a relink on it.
- **UA1 (OT3-1510) grew in value.** `a3f3ece2f` (OT3-1181/1290/1299, material classes) sets new state-set
  uniforms from `materials.yaml`; each extra uniform per StateSet is more work for the WebGL2 per-apply uniform walk
  UA1 removes. The 2.5-3.0 ms estimate predates it, so treat it as a floor; measure on the next WebGL2 s990 pair.
- **Diffs still apply in principle.** Since 2026-12-04 the engine changes near the bundle are in
  `renderingmanager.cpp`, `shadervisitor.cpp`, `shadermanager.cpp` and `scenemanager.cpp` (shader/material work);
  none touches the OSG patches (FL1/SG2/UA1-b live in our OSG patch set) or the light-StateSet code SG1 edits, but
  SG1 and BR1's exact diffs (passes 100/101) must be re-applied with `git apply --check` before a bake.
- **Pass 245 apply check (head `c370389b5`).** The bake artifact is `~/opentes3-work/gfx-diffs-combined/rank1-all.diff`
  (sha256 `fb4978c9dfe0`), which carries SG1 (OT3-1513), BR1 (OT3-1514), UA1 (OT3-1510), GG1/GG2 (OT3-1506), AU1 (OT3-1502) and WT1 (OT3-1503) together. Pass 247 correction: earlier passes called the GL glue part "FL1"; it is OT3-1506, and **FL1 proper (OT3-1505, ICO flush) is NOT in rank1-all.diff**:
  | diff | `git apply --check` on c370389b5 | refreshed | syntax (syn-hooks.sh, with and without OMW_TEST_HOOKS) |
  |---|---|---|---|
  | rank1-all.diff (SG1+BR1+UA1+GG1/GG2+AU1+WT1) | **applies clean** | not needed | ok: renderingmanager.cpp, lightmanager.cpp/.hpp, shaders.hpp, fast_uniforms.cpp, osg_gl_fastleaf.cpp, osg_wgpu_bridge.cpp, wg_glquiet.cpp, wgpu_scene.cpp (18/18); `node --check` both glue .js and `bash -n link-openmw.sh` ok |
  | pass104/sg1.diff (standalone) | fails (shaders.hpp, settings-default.cfg, index.html) | no: superseded by rank1-all | n/a |
  | pass104/br1.diff (standalone) | fails (wg_perf_test.cpp) | no: superseded | n/a |
  | pass104/au1.diff (standalone) | applies | not needed (superseded) | n/a |
  | pass108/ua1-step1-3.diff (standalone) | fails (webgpu-perf/wgsl tests, index.html) | no: superseded | n/a |
  FL1 (OT3-1505) had **no diff anywhere** until pass 248 (now `~/opentes3-work/gfx-diffs-combined/fl1-osg.diff`, see the FL1 draft section): not in rank1-all.diff, not in `~/opentes3-work` (no `*.diff`/`*.patch` names `flushDeletedGLObjects`, `_pendingFlush` or OT3-1505), not in `wasm-build/patches/osg-emscripten.patch`. It exists only as the design in the FL1 section above and needs the OSG patch + builder rebuild; it is not part of hotfix 14. The standalone pass-10x diffs are historical; bake from
  rank1-all.diff only, so no `*-r2.diff` was written. renderingmanager.cpp now syntax-checks on the host (syn-hooks
  stubs SDL), which pass 109 could not do. Server tests of the bundle were not rerun this pass (CPU kept light).
- **No new frame-time evidence.** The newest logs (`proof13b.out` 12-05, `proof-8093645c*` 12-04,
  `buildprod-8093645c.log` 12-09) carry pass/fail lines only, no fps or frame-ms; the figures above are unchanged
  estimates. Cost/benefit verdict: still the cheapest large win (no look change, every tier saves), one engine
  rebake (+OSG rebuild for UA1-b/SG2/FL1). Waiting on the maintainer in `APPROVE-PATCHES.md`.
