# 1312: a tab that fell back to WebGL2 once stayed there for days

- **Where:** `play/index.html` (`omwSelectRenderer`, session mark `opentes3.gpuFallback`).
- **What:** the mark had no age. Browsers restore their tabs after a restart, session storage included, so "this
  tab" can be weeks, and every later visit in it was WebGL2.
- **Who:** players who keep the game's tab. **Severity:** medium.
- **Fix (OT3-2439, page only):** the mark carries its time. A page load 30 minutes or more later drops it, says so
  in the log and asks for WebGPU again. A game that is running is never changed over.
- **Proof:** `server/test/gpuladder.test.ts` (failed first).
