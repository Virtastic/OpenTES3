# 826: on WebGPU every shader was still compiled for WebGL, with the game stopped

- **Where:** WebGPU, the first world frame of a session, then the first sight of any new kind of object.
  `osg::Shader::PerContextShader::compileShader`, `osg::Program::PerContextProgram::linkProgram`.
- **What a player sees:** the loading screen goes and the picture stands still for 1 to 4 seconds.
- **Who:** nearly every WebGPU session. Live, 216 hours to 2026-12-22: 146 five-second windows with a renderer frame over
  one second; 143 of them hold the session's first 25 or so pipelines. Creating those pipelines took about 0.1 ms each
  on the main thread, so they are not what blocks, and making them off the main thread (OT3-1789) does not help.
- **Cause:** the game still sets up every program in the hidden WebGL2 context that WebGPU pages keep, and asks at once
  whether it compiled and linked. Both answers wait for the graphics driver's compiler. On WebGL2 pages, where the same
  wait is measured, 78 programs cost 1,462 ms and the slowest about 400 ms. Nothing is ever drawn with them on WebGPU.
- **Severity:** high.
- **Fix (OT3-2219, engine rebake):** while WebGPU draws, a program whose two shaders are in the WGSL bake is not compiled
  or linked in WebGL (`wasm-build/webgpu/wg_gllink.hpp`). What the engine asks about it is answered from the baked
  module: its uniforms, their places, and that it is ready. A shader the bake lacks is compiled as before.
  `?wgrealgl=1` turns the old way on, to compare.
- **Proof:** `wg_gllink_test.cpp` (the driver is asked nothing for a baked program; failed first, there was no such code),
  `scene_logic_test.cpp`, `webgpu-glquiet.test.ts`. That the freeze is this wait is inferred from the live numbers above, not
  measured: the page does not time links on WebGPU. Scenario s2093 measures the first world frames; it has not run yet.
