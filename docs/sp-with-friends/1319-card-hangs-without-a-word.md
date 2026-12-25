# 1319: a graphics card that hangs without the browser reporting it left a frozen picture for good

- **Where:** `play/index.html` (`gpuWatch`), `wasm-build/webgpu/wg_losttrail.hpp`, `omw_webgpu.cpp`, `wgpu_scene.cpp`.
- **What:** every step down from WebGPU starts with something the browser says: a lost device, an error, a refused start.
  A card or driver that takes a frame and never finishes it says nothing. The picture stands still, the page goes on, and
  only a reload by hand helps. No live report names this; it was found by asking what is not covered.
- **Who:** a player whose driver hangs without a reset. Rare. **Severity:** high for that player: nothing but a frozen picture.
- **Fix (OT3-2557, page and engine):** the engine already asks for one frame at a time when its work is done (finding
  824). It now tells the page which frame it still waits for, and the page's one-second timer reads it. No new question to
  the card and nothing per frame. If the same frame is unfinished for 20 s, WebGPU starts anew, lighter, with the way
  down of [1311](1311-one-refused-pipeline-was-webgl2.md): once, and a second time within 30 minutes is WebGL2 for this visit.
- **What it does not take for a hang:**
  - a slow card: it finishes one frame, then another; only one and the same frame counts;
  - a hidden tab and a computer that slept: the count starts from nothing afterwards;
  - a cell that loads: seconds in which the page was busy are not counted, an answer could not have come in;
  - shaders being compiled: 60 s instead of 20 when pipelines were made just before that frame, and in the first two
    minutes of a start.
- **Proof:** `gpuladder.test.ts` "1319" (failed first) and `wg_losttrail_test.cpp`. In Chromium 159 with our page's renderer
  code and a compute shader that never ends, on a software adapter (a real card was not hung: others were using it):
  - no loss was reported in 20 s and frames went on being sent; the page noticed after 20 s;
  - with the browser's own watchdog on, the page was back on WebGPU 18 s after that, drawing;
  - the second hang in the same tab ended on WebGL2 (there the GPU process was ended by hand, the headless browser has no watchdog).
- **Known limits:**
  - The reload itself waits until the browser ends its hung GPU process. Without a watchdog the panel stays with its text.
  - If the picture on the screen waits for the hung work too, the page itself stood still after about 5 s, and no timer of
    ours can run. That was seen only in the headless browser without a watchdog; a normal one should end the GPU process
    then, which is a reported loss. That last step is not measured.
- **Left:** s2137 plays it with the engine (the answer is withheld, no real hang). Written, not run.
