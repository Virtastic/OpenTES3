# 1043: a graphics card with no room for one more texture froze the picture and put the tab on WebGL2

**Where.** `play/index.html`, `omwWebGpuError` (the engine's `onUncapturedError`).

**What the player sees.** The picture stops, then "Switching graphics to WebGL2" and a reload.

**Who.** WebGPU players whose graphics card is full: small machines, or many tabs. Not seen in 260 hours of live log (no
error of type 3), so this is a guard for a case that has not been reported.

**Severity.** Low by what was seen, high for the player it happens to.

**Cause.** Two kinds of "full" were handled well: a render target steps down in place (OT3-1822) and a lost device comes
back on WebGPU (OT3-1823). An ordinary texture or buffer was not told apart from any other error. The object is invalid,
every frame that names it is refused, and after 30 such errors the tab gives up on WebGPU, which was not at fault.

**Fix.** An out-of-memory error reloads at once, on WebGPU, with the same lighter steps as after a lost device (shadow maps
halved, render scale 0.75; kept for three days like those). The reload gives all the memory back and the player comes back
where they were. If it happens again within half an hour, the tab goes on with WebGL2, and nothing is remembered.

**Proof.** `server/test/gpuloss.test.ts` (failed before: no reload). Page only. A real full card was not tried.

## Checked beside it, no defect

- **The engine's own memory.** A failed `new` in the engine calls `abort()`: the linked `operator new` is the allocator's
  `mi_new` (symbol map of the 2026-12-13 build), and in emscripten's build that does not throw. The page shows "The game
  ran out of memory" with a Rejoin button, and the crash panel that follows does not replace it. So there is no frozen page.
- One gap: when the failed growth was on a worker thread, the page does not know it was memory and says "The game hit a
  fatal error". It has a Reload button all the same.
