# 1314: a graphics card that never answers left the player at the loading screen

- **Where:** `play/index.html` (`omwWebGpuProbe`, `gpuWatch`).
- **What:** `requestAdapter` and `requestDevice` were awaited without a limit, by the page before the engine loads and
  by the engine at its start. A GPU process that hangs instead of dying answers neither.
- **Who:** nobody seen; the live log cannot show it, since such a page says nothing. **Severity:** high for the
  player it happens to, rare.
- **Fix (OT3-2441, page only):** the page waits 15 s (`request-adapter-timeout`, `request-device-timeout`) and starts on
  WebGL2 for that load only. The engine gets 30 s in which the page was free to run (a long load does not count),
  then `start-failed`.
- **Not covered:** a card that stops working while the game runs and is never reported lost. Windows resets it after 2 s
  and the browsers watch their GPU process, so a loss is expected there; not tried.
- **Proof:** `server/test/gpuladder.test.ts`. On the old page the test never ended.
