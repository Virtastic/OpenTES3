# 1775: the log said that a graphics card was lost, not whether the player came back, or when

- **Where:** `play/index.html` (`watchBack`, `__omwGpuStep`), `server/src/net/http.ts`, `deploy/mp-health.py`.
- **What:** a step down and the next page start each wrote a line. Whether the player was in the world again, and after how many seconds, was nowhere: the black screen of
  finding 1773 looked like a success. A lost WebGL context, on a page that plays with WebGL2, was not counted at all.
- **Severity:** medium: nothing changes for the player, but it is the only way to see such a fault live.
- **Fix (OT3-3034, page and server):** `[renderer] back to=webgpu why=device-lost fam=firefox after=34` when the first cell after the reload is entered; the server counts it
  (`opentes3_client_renderer_total{what="back"}`) and `mp-health.py` sets it against the reloads, with the median and the longest time. More steps than returns are
  players who left or could not go on. A lost WebGL context is `step ... why=context-lost`.
- **Left:** "in the world" is the engine's word. A tab that Firefox no longer draws gets no engine frames, so it does not say it.
- **Proof:** `server/test/gpuladder.test.ts`, `mphealth.test.ts` (failed first). Not run with the game.
