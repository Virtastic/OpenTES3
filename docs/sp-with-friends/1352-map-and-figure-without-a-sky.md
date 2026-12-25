# 1352: the map and the inventory figure were drawn with nothing on the sky unit

- **Where:** `openmw/apps/openmw/mwrender/localmap.cpp`, `characterpreview.cpp`.
- **What:** every scene shader samples a picture of the sky, which the engine binds at its root group. The local map,
  the inventory figure and the race preview hang from the post-processor, above that group, so nothing was on that unit
  for them.
- **What the player sees:** nothing. The shaders give the sky no weight in these pictures.
- **Why it matters:** WebGPU counts each such draw as one that misses a texture. The number that is to tell whether
  players miss textures was never quiet: live, 36 of 310 WebGPU sessions had it long after the start, for one frame at a
  time, up to 1,214 draws in one. (`maskMap`, the other name in that count, was OT3-1788.)
- **Severity:** low for players; it hid real faults from us.
- **Fix:** these cameras bind a white picture of one pixel on that unit (`bindNoSky`, `mwrender/util.cpp`).
- **Proof:** `nosky.test.ts` failed first; it reads the source and does not run the engine. The files compile with g++
  and clang. Needs an engine rebake. Then `missTextures=0` in every `[telemetry]` line of a WebGPU client. OT3-2614.
