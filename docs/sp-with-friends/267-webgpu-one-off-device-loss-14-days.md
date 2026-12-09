# 267: a one-off WebGPU device loss stranded the browser on WebGL2 for 14 days

- **Where:** `play/index.html` RENDERER block (`omwWebGpuFail`, `omwGpuFailSticky`, new `omwGpuFailVerdict`).
- **What:** with WebGPU the server's policy default, ANY device loss with reason `unknown` wrote
  `localStorage opentes3.gpuFailed` (OT3-1499), so every tab in that browser profile booted WebGL2 for
  14 days. Losses that are not the machine: a Windows TDR caused by another app, a driver update, the
  GPU process restarting, sleep/resume, the browser reclaiming a backgrounded tab's GPU.
- **Reproduce:** policy default, WebGPU running for 10 minutes, `omwWebGpuDeviceLost(1, 'GPU process was lost')`;
  open a new tab: `failed-this-browser:device-lost`.
- **Who:** every WebGPU-default player whose GPU had one hiccup. **Severity:** medium (silently loses WebGPU,
  the default the maintainer chose, for two weeks).
- **Fix:** a device loss is remembered only if its message names a hang (`hung`, `hang`, TDR), it came within
  `OMW_GPU_LOST_EARLY_MS` (120 s) of WebGPU starting (OT3-1499's iGPU hung 3 s in), or it is the second
  loss within the keep window (`opentes3.gpuLostStrike`). A loss while the tab is hidden never counts.
  `gpu-errors-pipeline` stays remembered. The tab itself still reloads onto WebGL2 (unchanged).
  Picking a renderer in Settings clears the strike as well. The device-lost message now reaches the verdict.
- **Proof:** `server/test/renderer-select.test.ts` "finding 267" (fails before: no verdict; the late one-off
  loss wrote gpuFailed). Page only: no engine rebake, no peer rebuild.

## Part (1) of the hunt, checked, no finding
Every adapter requirement the WebGPU bake uses against what the probe checks:
- features: `texture-compression-bc` required and probed; `depth32float-stencil8` (falls back to
  depth24plus-stencil8), `clip-distances` (shader fallback), `timestamp-query` optional with fallbacks.
  `rg11b10ufloat` render targets are mapped to `rgba16float` (no `rg11b10ufloat-renderable` needed).
- limits: the engine requests no `requiredLimits` (defaults, guaranteed on every adapter); textures are
  clamped to `maxTextureDimension2D`.
- WGSL: only the ripples' `texture_storage_2d<rgba16float, read>` needs a language feature (finding 266).
  No `enable f16` / subgroups in the templates.
- Open question (unproven): `float32-filterable` is optional but nothing in the engine checks it before
  binding an `rgba32float`/`r32float` texture as filterable `float`. Only GL_FLOAT image uploads and omwfx
  `rgba32f`/`r32f` targets produce those; none was found on the shipped path, so it was not made required
  (it would push mobile adapters off WebGPU). Worth a check in the next WebGPU bake log.
