# 831: on a slow frame rate the reading of the GPU's time made the browser refuse whole frames

- **Where:** WebGPU; `wasm-build/webgpu/wg_gputime.hpp` (`Sampler`), `wasm-build/webgpu/wgpu_scene.cpp` (`endFrame`).
- **What a player sees:** at most two frames a second are not drawn. What the browser shows instead was not looked at. A
  picture drawn once (a map tile, the doll) that falls into such a frame is lost with it.
- **Cause:** every half second one frame's GPU time is copied into a buffer and read back (OT3-1893). The next frame, which
  is not timed, marked the buffer as free although it was still being read. When the reading took longer than half a second
  (a queue of slow frames), the next timed frame wrote into it. WebGPU refuses a submit with one bad command as a whole, and
  the copy was in the frame's own submit.
- **Who:** browsers with timestamp queries, when a reading takes over half a second: seen at 60 to 110 ms a frame (s2005,
  every client, images of e737b718). Not in the live version 8093645c, which has no such reading.
- **WebGL2:** the page counts every WebGPU error, and 30 in 10 s send the player to WebGL2. This one comes at most once in half a
  second, about 20 in 10 s: not enough alone, but ten others of any kind were enough with it.
- **Severity:** high.
- **Fix (OT3-2457, engine rebake):** the buffer stays taken until its reading is over. The copy has a submit of its own after the
  frame's, so no frame depends on it, and an error scope, so its errors do not reach the page: the reading then stops and the
  estimate takes its place.
- **The other read-backs** (read, no such fault; nothing else in `wasm-build/webgpu` maps a buffer): the sun's visibility
  (`OcclusionBook`), and `wg_readback.hpp` `Slots`, which the world map, the save thumbnails and the screenshots go through.
  Both keep a slot until its callback has run, whatever the frames between do. Their copies stay in the frame's submit.
- **Off switch:** `?gputime=0` (as before): nothing is timed.
- **Proof:** `wg_gputime_test.cpp` `slowReadback` (failed first), `webgpu-gputime.test.ts`. Not run in a browser.
