# 1315: a game reloaded in a hidden tab gave up on WebGPU, and held its graphics memory twice

- **Where:** `play/index.html` (`omwWebGpuProbeBack`); `wasm-build/webgpu/omw_webgpu.cpp` (`runAfterSubmitHooks`).
- **What:** a card lost while the player looks elsewhere reloads the page there.
  - The page asked for the card for 7.5 s, then took WebGL2, though nobody was waiting.
  - The hidden WebGL context is made quiet (1x1 storage, no uploads) from an animation frame. A hidden tab gets none,
    while an online game goes on drawing from a timer, so the context took a second copy of every texture and
    buffer until the tab was looked at.
- **Who:** online players with the game in another tab. **Severity:** medium: a second loss, for want of memory, is
  likelier just then.
- **Fix (OT3-2442, page and engine rebake):** the page asks every 4 s for as long as the tab is hidden, and the 7.5 s
  start when it is seen. The engine makes the context quiet at the end of a frame too.
- **Proof:** the page half in `server/test/gpuladder.test.ts` (failed first). The engine half is syntax-checked only: in
  a bake, `[gpu] hidden GL quiet: on` must appear in a client whose tab was hidden from the start.
