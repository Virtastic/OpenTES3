# 1354: near a campfire in the sewers of Old Mournhold the whole tab went from WebGPU to WebGL2

- **Where:** `wasm-build/webgpu/` (`tools/nif-scan.mjs`, `nif-materials.json`, `permutations.mjs`, `scene_logic.cpp`,
  `osg/osg_wgpu_bridge.cpp`).
- **What the player saw:** the page reloaded by itself while they played, and the tab stayed on WebGL2
  (`failed-this-tab:wgsl-miss`).
- **How to reproduce:** WebGPU, enter "Old Mournhold: Temple Sewers West" (Tribunal). Seen in the quest run of
  `ms_blackdart` on fa9f1157, low settings.
- **Who:** every WebGPU player, on every setting, in two cells: Temple Sewers West (the smoke and fire of
  `light_logpile.nif`) and "Old Mournhold: Abandoned Crypt" (the dust of `act_rockslide01.nif`).
- **Severity:** high where it happens, rare.
- **Root cause:** WebGPU draws only with shaders made at build time, for a list that comes from a scan of all meshes. Five
  meshes blend towards "destination alpha", which the loader turns into additive blending. The scan wrote them down as
  plain blending, so two shaders were never made. The checker could not see it: it starts from the same scan.
  The key was found by reading the cell's meshes. The run's log had lost it.
- **Fix, the list:** the scan reads the blend as the loader does. Two materials more (4 keys, 16 fragment sources). The
  weathers' meshes, the rain and the rings on simple water are now in the checker too; their shaders were there already.
- **Fix, the class:** a shader that is missing no longer costs WebGPU. When no dropped map leads to a baked one
  (OT3-1801), the draw takes the nearest of all that are baked (`nearestCost`), never one that needs something the draw
  does not bring. The log line says what was asked for and what was drawn. The character preview's shaders take part.
  A tab still goes to WebGL2 for settings nobody made shaders for, or for a mesh with no picture at all.
- **Proof:** `webgpu-keycheck.test.ts` holds the scan against the loader's own lines, for every blend and test;
  `webgpu-keyfallback.test.ts` takes each object shader away in turn, and asks for every retail material in every state
  added after loading; `scene_logic_test.cpp`. Not run in the game: needs an engine rebake with the shader bake. OT3-2659.
