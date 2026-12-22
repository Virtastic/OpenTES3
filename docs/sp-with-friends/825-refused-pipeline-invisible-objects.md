# 825: a pipeline the GPU refused off the main thread left its objects invisible

- **Where:** WebGPU, `wasm-build/webgpu/wgpu_scene.cpp` (`pipelineFor`, `onPipelineAsync`), `play/index.html`
  (`omwGpuErrorFatal`).
- **What:** from the third new pipeline of a frame on, pipelines are made with `createRenderPipelineAsync` (OT3-1789). A
  refusal there is a rejected promise, not a WebGPU error, so the page did not hear of it. The engine kept an empty
  entry for the key: every object drawn with that pipeline was skipped until the page was reloaded, with one line
  in the log.
- **Who:** nobody yet: OT3-1789 is not live. Before it, the same refusal was an error the page acts on (WebGL2 for the
  tab, OT3-1498), as it did for a Windows player whose shader compiler rejected one pipeline.
- **Severity:** high when it happens: buildings, people or terrain missing for the session.
- **Fix (OT3-2114, engine rebake):** the next draw that needs a refused pipeline makes it on the main thread, once. If
  the refusal was a passing one (no memory to compile with), the object appears; if not, the browser reports the
  error and the page's rule applies again. The pipeline is not recorded for the next boot's prewarm.
- **Firefox:** the page knew only Chrome's words for a shader or pipeline that cannot be built. Firefox says
  `RenderPipeline with 'x' label is invalid` and `Shader 'x' validation error` (wgpu-core source); both count now.
- **Proof:** `webgpu-build.test.ts` and `renderer-select.test.ts` (failed first).
  Scenario s1998 refuses every such creation in a real browser; it has not run yet.
