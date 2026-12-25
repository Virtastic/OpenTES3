# 1660: five seconds after a town was left, everything it held was deleted inside one frame

- **Where:** `components/resource/objectcache.hpp` (`update`), `multiobjectcache.cpp`, `components/sceneutil/unrefqueue.cpp`,
  `workqueue.cpp`.
- **What:** models, pictures, collision shapes and pieces of ground that nobody uses any more leave the caches together,
  5 s after the last use, and everything that stood in the cells left behind goes at the end of the frame of the change.
  The engine hands both to a worker thread to delete. In the browser the work queue runs on the caller, so the main
  thread did it, all in one frame.
- **What the player sees:** a jerk 5 to 10 s after a door, a teleport or a ride, while walking in the new place.
- **Measured:** objects like the game's (OSG on the host, a fast laptop under load): 2,500 placed objects 10 to 18 ms,
  700 models 16 to 24 ms. In wasm on a weak laptop a multiple of that; not measured there.
- **Who:** everyone; worst on slow processors. **Severity:** medium.
- **How found:** by reading what runs on the caller. Not picked out in the live log: the telemetry has no name for it.
- **Fix (OT3-2793, engine rebake):** in the browser both go into one list, and every frame lets some of it go: 1.5 ms worth, or
  1/240 of what waits if that is more. The sim peer and native builds are unchanged.
- **Proof:** `server/test/slowrelease1660.test.ts` runs the rule on the host: 64 ms of deleting takes no more than 1.7 ms in
  any frame and is done in under 60 frames; on a machine ten times slower no frame passes 4 ms and nothing piles up
  from one town to the next. Not run in the game. s2069 and s2070 walk through 20 towns.
