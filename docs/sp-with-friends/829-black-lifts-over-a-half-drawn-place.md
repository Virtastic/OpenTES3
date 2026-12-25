# 829: the black after a door or a journey lifted over a place that was not all there yet

- **Where:** WebGPU; `openmw/apps/openmw/mwgui/screenfader.cpp`, `wasm-build/webgpu/wgpu_scene.cpp`.
- **What a player sees:** through a door, off a silt strider or into a new game, the screen clears and walls, furniture
  or people appear one after the other in the first moments.
- **Cause:** a mesh whose pipeline still compiles is left out of the frame (OT3-1789), and in a new place everything can be
  new. The game's own fade from black starts in the first frame after the loading; that frame's time step holds the end
  of the loading too, so the fade could be over before the place was drawn once.
- **Who:** WebGPU players, most on a first visit (the prepared list of OT3-1792 is empty) and in places unlike the
  ones seen before.
- **Severity:** medium.
- **Fix (OT3-2273, engine rebake):** the fade from black skips its first frame and then waits while the last frame left
  something out, for a second at most (`mwgui/fadehold.hpp`). Only the black screen: the red flash of a hit and blindness
  do not wait. Behind a loading screen that waits for the prepared pipelines the fade does not run at all; it was over
  before that screen went. A place already prepared is as quick as before.
- **Not covered:** a load so short (under 50 ms) that the screen never went black; a cell border crossed on foot.
- **Off switch:** `?wgfadehold=0` or `globalThis.__omwFadeHold = false`, or `wgfadehold` on the server's `[fx] off` list: the black lifts at once, as before.
- **Proof:** `fadehold.test.ts` (failed first). Scenario s2094 looks at the picture behind a door; it has not run yet.
