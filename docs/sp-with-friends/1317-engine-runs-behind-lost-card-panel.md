# 1317: the engine went on drawing behind the "Graphics context lost" panel, against a card that was gone

- **Where:** `play/index.html` (`omwGpuOverlay`, `pumpFrame`).
- **What:** after a lost graphics card the page shows its panel and reloads. The frame pump went on calling the engine
  until then. `killEngine` pauses emscripten's own loop, which this engine has not used since it got the pump.
  - The frame after the loss compiled shaders in a WebGL context that was gone. In one of two counted runs it threw
    (`[pump] frame threw`, `glGetAttachedShaders`), which the log reads as an engine crash.
  - Where the panel waits (no network, or the fifth loss in ten minutes) nothing stopped the frames, so the game went on
    unseen behind it. That part is read from the code.
- **Who:** everybody who loses the graphics card. **Severity:** low: the page reloads anyway.
- **Fix (OT3-2516, page only):** the panel stops the pump. The save before the reload (finding 1086) is its own call and
  does not need it.
- **Also here:** the log line called a loss `away` when a slow load had kept the page busy for 20 s. A sleep counts from
  two minutes after the start; the decision was the same before.
- **Proof:** `server/test/play-frame-pump.test.ts` and `gpuladder.test.ts` (both failed first). In Chromium 159 with the
  engine of hotfix 13 and a real crash of the GPU process: one engine frame after the loss with the page before the fix,
  none with the page after it; both came back on WebGPU.
- **Left:** a Seyda Neen start, single player, on one computer. Online it was not run (s2135).
