# The compile operation walks every buffer-object set each frame to delete nothing (pass 45, profile read)

> **Rebuild (pass 328): obsolete after step 3.** The walk goes with the hidden WebGL context, when the last draw has left OSG. Until then it is paid on every frame.

Priority: P2 (FL1), P3 (FL2, FL3). Engine side only: a small patch to our OSG copy (`deps/src/osg`, FL1/FL2) or
`renderingmanager.cpp` (FL3). Needs an OSG rebuild in `deps/wasm64` and an engine rebake; no peer change worth
measuring (the peer has no GL context), no assets, no licence question (OSG is OSGPL/LGPL-based; a patch to our copy
stays under it, as our other OSG patches do).

Not a graphics feature, but main-thread frame time on both renderers, so it counts against the same budget
(`perf-budget.md`).

## What we have now

- `renderingmanager.cpp:291-310` installs an `osgUtil::IncrementalCompileOperation` (ICO) on the emscripten build,
  with `setMinimumTimeAvailableForGLCompileAndDeletePerFrame(0.004)` and 1,000 objects a frame. The ICO runs every
  frame from `GraphicsContext::runOperations()`.
- Every run ends with `osg::flushDeletedGLObjects(contextID, currentTime, flushTime)`
  (`deps/src/osg/src/osgUtil/IncrementalCompileOperation.cpp:714`), even when nothing was compiled and nothing was
  orphaned. `ContextData::flushDeletedGLObjects` (`src/osg/ContextData.cpp:83`) `dynamic_cast`s each manager and
  calls it.
- `GLBufferObjectManager::flushDeletedGLObjects` (`src/osg/BufferObject.cpp:978`) loops over
  `_glBufferObjectSetMap`, which holds **one set per exact `BufferObjectProfile` (target, usage, byte size)**
  (`getGLBufferObjectSet`, line 917). Every distinct VBO/EBO size in the loaded world is its own set, so the map
  holds thousands of sets after a few cells (inferred from the cost; not counted yet, see Measure).
- For each set, `GLBufferObjectSet::flushDeletedGLBufferObjects` (line 515) takes the set's `OpenThreads::Mutex`
  (a real `pthread_mutex` in our `-pthread` build), checks the pending-orphan list, then the pool-size test.
  The pool maximum is the default 0, so the "plenty of space" early return never fires and it goes on to find
  the orphan list empty. The `ElapsedTime` timers around it read the clock (`__clock_gettime` shows under it in
  the profile).

## Evidence

Self time of `osg::GLBufferObjectManager::flushDeletedGLObjects`, Dec 1 frame profiles
(`~/opentes3-work/logs/wg10-2-webgpu-sky/*.cpuprofile`, engine `34869993`, names from that build's
`openmw.js.symbols`; the whole call is under `ContextData::flushDeletedGLObjects` <
`IncrementalCompileOperation::operator()` < `runOperations` < `renderingTraversals`):

| run | frames | ms/frame |
|---|---|---|
| WebGL2 noon-street | 126 | 0.46 |
| WebGL2 noon-east-up | 112 | 0.43 |
| WebGPU noon-street | 120 | 0.37 |
| WebGPU noon-east-up | 97 | 0.40 |

0.37-0.46 ms every frame on the A750 laptop, on both renderers (the WebGPU build still creates the GL buffer
objects), in a static scene where nothing is deleted. It is the largest OSG function that does no rendering
work. Native OpenMW pays the same walk, but a native uncontended mutex and loop are several times cheaper than
wasm64 with V8's `pthread_mutex` emulation.

## Improvement

- **FL1 (P2): skip the walk when nothing is orphaned.** In `GLBufferObjectManager::flushDeletedGLObjects`
  return at once when `_numOrphanedGLBufferObjects == 0` and no set has pending orphans (keep one manager-level
  "pending" flag that `GLBufferObjectSet::orphan` sets under its lock and the flush clears). Same for the texture
  object manager if it shows up later. Behaviour is unchanged: the walk only ever deleted orphans. Expect the
  0.4 ms to drop to near zero except in frames after a cell unload.
- **FL2 (P3): set a pool maximum.** `DisplaySettings::setMaxBufferObjectPoolSize` (or the manager's
  `setMaxGLBufferObjectPoolSize`) to a value above the working set makes the existing "plenty of space" return
  fire before the orphan checks. Cheaper to try (no OSG patch), but it still takes every set's lock, so it saves
  only part of it, and it changes when orphans are freed (they would stay until the pool is full: GPU memory).
- **FL3 (P3): flush every Nth frame.** Call the ICO's flush part only every 8th frame, or only after a cell
  unload. Needs an ICO subclass or patch; FL1 makes it unnecessary.

## Cost and risk

- Effort: FL1 is ~20 lines in OSG plus an OSG rebuild (`build-deps.sh osg`) and an engine rebake. Cost-saving
  on every tier, so it may be on by default on low too.
- Browser/MP risk: none for MP (client-only). The one risk is a leaked GL buffer if the pending flag misses an
  orphan path; check `GLBufferObjectSet::orphan` and `handlePendingOrphandedGLBufferObjects` are the only entry
  points, and watch `arenaMiB` / `uniformKiB` and GPU memory over s989/s990 and a cell-crossing walk.

## Measure

1. Before patching, count the sets: log `_glBufferObjectSetMap.size()` once a second behind a debug switch (or
   read it with `GLBufferObjectManager::reportStats`).
2. s989/s990 frame p50/p95 per view, FL1 off against on, same bake. Expect about -0.4 ms on both renderers.

Related: `perf-webaudio-listener-fanout.md`, `perf-webgpu-draw-timers-in-production.md` (the other
per-frame main-thread costs found in the same profiles). Ticket: OT3-1505 (new).

## OSG patch spec (pass 54)

The OSG-side change here (FL1 / SG2 / UA1 option b) is specified, with the one-go staging into `deps/wasm64` and
`openmw-builder64:1`, in `perf-osg-patch-bundle-fl1-sg2-ua1b.md`.

## Written on 25 December 2026 (OT3-1505): a list of the sets with orphans, instead of FL1

- **Measured** (single player, WebGPU, Arc, 30 minutes of walking, release engine `39084345aa81`,
  `logs/tour-rc-compare.out`): the sizes known grow from 1,858 to 4,594 and level off, the walk from 0.42 to 1.33 ms a frame
  with them, 0.9 of the 1.1 ms the frame grew by. A page opened again is back at 0.45 ms.
  The engine before it (`541aa95e601e`, `logs/tour-compare.out`) does the same: 1,871 to 4,320 sizes, 0.50 to 1.44 ms.
- **The patch** (`wasm-build/patches/osg-emscripten.patch`, `include/osg/BufferObject`, `src/osg/BufferObject.cpp`):
  `GLBufferObjectSet::orphan()` puts its set on the manager's list, once; `flushDeletedGLObjects()` visits the listed sets, in
  the order of the map, and puts back those it did not reach or empty. FL1's flag would have saved only the frames in which no
  buffer is let go; one released buffer would still have cost the whole walk.
- **Empty sets stay in the map.** `GLBufferObject::_set` and the list are plain pointers to them, the same meshes and so the
  same sizes come back at the next visit, and an unvisited set costs a few hundred bytes and no time.
- **Not changed:** `flushAll`, `discardAll`, `deleteAll` and `makeSpace` walk the whole map (level changes and shutdown); a set
  they emptied is visited once more and leaves the list. The texture manager has the same loop over few sets (0.03 ms).
- **Test:** `server/test/osgbufferwalk.test.ts` drives OSG's file as shipped and as patched through the same 3,000 frames: the
  same buffers go in the same frames and order; with 5,000 sizes known an idle flush locks 1 mutex instead of 5,000.
- **Build:** new OSG (`git -C deps/src/osg checkout -- .`, `fetch-deps.sh osg`, `build-deps.sh osg`), then `openmw-builder64:1`,
  then the engine. Two classes of a public header change their layout, so the engine is compiled again, never only linked.
  The other libraries and the peer (Ubuntu's OSG) stay. `build-osg.sh` refuses a tree with the older patch.
- **Open:** the gain in the browser, by the same tour.
