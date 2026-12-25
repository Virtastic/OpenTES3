# 830: on a first visit nothing was prepared

- **Where:** WebGPU; `wasm-build/webgpu/wgpu_scene.cpp` (`prewarmTick`, `shippedTick`), `play/index.html` (`omwGpuListStart`).
- **What a player sees:** on the first visit every new kind of thing (a wall, a creature, rain, a spell) appears a moment
  late or costs a hitch, on every new place. A second visit is better.
- **Cause:** pipelines are prepared from a list this browser recorded on earlier visits (OT3-1792). A new browser has none. The
  live version does not have that preparation at all, so after the release every player starts without a list.
- **Who:** every WebGPU player on the first visit after this release, and after a release that changes the shaders.
- **Severity:** medium.
- **Fix (OT3-2302, engine rebake and page):** a release ships a recorded list, `play/gpu-pipelines.txt`. How it is chosen,
  prepared and recorded: docs/WEBGPU.md, "When a pipeline is made".
- **What must not happen, and what stands against it:**
  - a mesh missing for good: an entry that is refused, skipped or fails leaves the draw to make its own; one that is never
    answered is made by the draw after 600 frames;
  - a black screen: a loading screen waits 3 s at most in all, for the first 64, and never for the file (the first one of a start does not wait at all: 1669);
  - a card lost by preparing too much: 8 in the making at most, 4 on the low tier, 2 while playing; a card lost, out of memory
    or a tab killed meanwhile does not get the list again on that engine version;
  - WebGL2 because of an old entry: a shader this build lacks is skipped, one that needs clip distances is replaced by its
    plain twin on a card without them, and errors stay in a scope of their own.
- **Not covered:** the file in the repository is still empty: until s2096 has run and its list is committed, a first visit is as
  before. Whether 256 entries hold the whole tour, and how long the preparation takes on a small card, is not measured.
  Mournhold is on the full form of the tour only.
- **What is left without a list** (live version 8093645c, 9 days to 2026-12-22, telemetry lines of 5 s; the first 90 s of play
  after the first line outdoors, WebGPU, 29 sessions at most): 61 lines have a frame over 250 ms. In 45 of them the game stood
  still for files for more than half as long as that frame (median frame 0.6 s, the longest 8.5 s with 7.8 s of files); in 6 it
  made five or more pipelines instead (0.5 to 1.0 s). That version made every pipeline on the spot. This one makes on the spot
  only the interface and pictures drawn once, and two a frame for the ground and for things already in the picture.
- **Off switch:** `?wgshipped=0`, or `wgshipped` on the server's `[fx] off` list.
- **The way from a recording to the engine** (checked 2026-12-23 on a made-up recording, with the engine's own reader and
  writer on the host): a file cut off anywhere gives only whole records; a list of another shader bake gives nothing and is said;
  a browser without clip distances (Firefox) gets the plain twins; a tier nobody recorded prepares nothing. Mended on the way:
  `write` after recording one tier threw the other tiers' parts away; a page that loaded again in the middle of a leg replaced
  what it had recorded before with the little it drew after; the stand-in for an integrated card drew the ambient shade pass, which
  such a card does not have. `write` and `check` now name the tiers without a record.
- **Proof:** `webgpu-shippedlist.test.ts` and the "830" checks of `scene_logic_test.cpp`. Not run in a browser.
