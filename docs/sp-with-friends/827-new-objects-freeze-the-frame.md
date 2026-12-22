# 827: walking into something new stopped the game while its shader compiled

- **Where:** WebGPU, `wasm-build/webgpu/wgpu_scene.cpp` (`Scene::draw`, `pipelineFor`), `PipelineStats::createSync`.
- **What a player sees:** a hitch each time something with a new kind of material comes into view: turning round in town,
  a cell change, nightfall. In a crowded moment the other way round: a person who gets a spell's glow vanishes for a
  moment.
- **Cause:** the first two new pipelines of every frame were made on the spot and the rest off the main thread
  (OT3-1789), in the order they were drawn. On a walk they come one at a time (60 in a local run, the last 8 alone in
  their frames), so every one was made on the spot and the frame waited for the driver's compiler.
- **Who:** every WebGPU player. Live, 60 of the 70 windows with a renderer frame of 250 to 1000 ms hold new pipelines
  (part of that wait is finding 826's).
- **Severity:** high.
- **Fix (OT3-2249, engine rebake):** the budget of two a frame is for what is on the screen: a mesh this kind of pass
  has drawn before, and the ground, whose pieces replace each other. Everything new waits off the main thread and
  appears when its pipeline lands. The interface and the pictures drawn once are made at once, as before.
- **Off switch:** `?wgappear=0` or `globalThis.__omwWgpuAppear = false`, or `wgappear` on the server's `[fx] off` list: two a frame on the spot, whatever they are for.
- **Proof:** `scene_logic_test.cpp` (failed first), `webgpu-logic.test.ts`, `webgpu-oneshot.test.ts`. Scenarios s2093 and s2094
  count the long frames and the draws left out on a walk and a cell change; they have not run yet.
