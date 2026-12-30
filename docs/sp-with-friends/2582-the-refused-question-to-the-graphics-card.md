# 2582: the graphics process died and one question of the game was refused with nobody listening

- **Where:** `wasm-build/webgpu/wgpu_scene.cpp` (`omw_wg_work_done_js`, `whenWorkDone`).
- **What:** every few frames the WebGPU renderer asks the browser to say when the work it sent is done (findings 824 and
  1319). When the browser's graphics process dies, that question is refused. The library between the engine and the browser
  listens for "done" only. So the refusal was an uncaught exception ("A valid external Instance reference no longer
  exists"), and the engine was never told.
- **Who:** a player on WebGPU whose graphics process or driver crashes. **Severity:** low. The way back does not hang on it:
  the lost card is reported by itself, and the page reloads into WebGPU (s2135, verdict 1313, 24 December: passed). What it did:
  - an error line in the page's log, and with the debug display on, the log opened by itself;
  - every harness run in which it happened was red for it. s2135 had to leave this one line out.
- **Fix (OT3-3448, engine):** the engine asks the browser itself and hears both answers. After "not done" the watch gives up,
  as it was written to do (finding 1319), and the estimate of the card's time is asked for again at the next timed frame.
  s2135 no longer leaves the line out.
- **And from the review:** before, a refusal left the frame waiting, and after 20 s (60 s with new pipelines) the page started
  anew ("gpu-stuck"). With every refusal ending the wait, a browser that refuses for ever and never reports the lost card would
  no longer be noticed. From the second refusal in a row on, the engine now names the frame of the first as the one that did
  not finish, so the page's watch acts as before, in the same time. One answered question sets it back (`wg_losttrail.hpp`).
- **From the second review:** a browser without that question at all (`onSubmittedWorkDone` missing) was told to the engine as a refusal
  too. Two frames later a healthy game would have looked hung, and the page would have started anew every 20 s. It has an answer of its own now
  (`notAsked`): nobody waits, and nothing is counted.
- **Looked at as well:** the other questions of that library (map a buffer, build a pipeline, an error scope, the adapter,
  the device) all have an ear for a refusal.
- **Proof:** `gpuworkdone2582.test.ts` runs the engine's own lines against a queue that refuses; `wg_losttrail_test.cpp` has
  refusals in a row and the answer that ends them. Not run yet.
- **Left:** s2135 with the next engine image: a real crash of the graphics process, now without the exception.
