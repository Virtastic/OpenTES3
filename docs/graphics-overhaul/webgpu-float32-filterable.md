# WebGPU: 32-bit float textures and `float32-filterable` (finding 267 open question, pass 273)

**Verdict: no shipped path is affected today; one latent hole, cheap guard drafted. Priority: low (P3), ride the next WebGPU change, no rebake needed on its own.**

## The question

The device requests `float32-filterable` only if the adapter offers it (`wasm-build/webgpu/omw_webgpu.cpp`
`kFeatures`, `required = false`; `play/index.html` `OMW_GPU_FEATURES` optional list). Nothing checks it
before a `r32float` / `rgba32float` texture is bound where the layout says `sampleType: 'float'`
(a `texture_2d<f32>` paired with a filtering sampler). On an adapter without the feature (many iGPU
drivers, Safari, mobile) that bind group is invalid.

## What can reach a 32-bit float colour format (from code)

| path | where | format chosen |
|---|---|---|
| RTT colour attachments | `scene_logic.cpp renderTargetFormat` | `GL_RGBA32F/RGB32F` -> `RGBA32Float`, `GL_R32F` -> `R32Float` |
| image uploads with `GL_FLOAT` data | `scene_logic.cpp planUploadRaw` | `RGBA` -> `RGBA32Float`, `RED` -> `R32Float` |
| post scene colour (HDR) | `wgpu_scene.cpp ensurePostTargets` | clamped to `RGBA16Float` or `RGBA8Unorm` |
| storage textures (ripples compute) | `wgpu_scene.cpp` | `StorageBinding` only added for `RGBA16Float` |

What the engine actually creates with the hotfix-15 look on:

- HDR scene: `postprocessor.cpp` `GL_RGBA16F_ARB` -> rgba16float (and ensurePostTargets clamps anyway).
- Eye adaptation / luminance: `luminancecalculator.cpp` `GL_R16F`; `eyeadapt.omwfx` `rgba16f`.
- SSAO: `ssao.omwfx` `r16f` x2. God rays: `godrays.omwfx` `rgba16f` x2. Bloom: `rgb16f` -> rgba16float.
- Water ripples: `ripples.cpp` `GL_RGBA16F` (source type `GL_FLOAT` only matters to GL; RTTs pick by internal format).
- Scene colour format: `sceneutil/color.cpp` forces `GL_RGBA8` on the web.
- Every shipped `.omwfx` (`fsroot/resources/vfs/shaders/`): 4x r16f, 6x rgb16f, 10x rgba16f, **no 32f**.
- No `allocateImage(..., GL_FLOAT)` for colour (the only one is the 1x1 fake shadow map, a depth format: Depth/UnfilterableFloat path, OT3-984).
- Depth32Float is handled already: `sampleTypeAccepts` only lets it bind as Depth or UnfilterableFloat.

So on WebGL2-parity content nothing ships unfilterable. The wg_post blit layout (`sampleType Float`,
filtering sampler) only ever sees the clamped post targets.

## The latent hole

`sampleTypeAccepts(TextureSample, TexFormat)` (`scene_logic.cpp`, OT3-984) treats every colour format as
`Float`-compatible, including `R32Float`/`RGBA32Float`. A 32f texture would come from:
- an `.omwfx` that declares `internal_format = rgba32f | r32f | rgb32f` (the parser accepts them, `components/fx/parseconstants.hpp`; `technique.cpp` turns rgb32f into rgba32f) -- a future shader of ours or a player's mod shader;
- a float image upload (no content path today).

What would happen on an adapter without the feature: `createBindGroup` raises a validation error,
the frame's command buffer is invalid (nothing drawn that frame), every frame repeats it, the page's
`omwWebGpuError` burst counter (`OMW_GPU_ERROR_LIMIT`, OT3-255) sends the tab back to WebGL2 --
a reload, not a device loss, and with WebGPU the default (DECISIONS row 29) it would hit exactly the
iGPU/Safari population the harness's Arc A750 never shows (the A750 has the feature).

## Fix options

1. **Guard in `sampleTypeAccepts` (drafted).** Pass `hasFeature(Float32Filterable)`; without it a 32f
   colour format accepts only `UnfilterableFloat`. The existing OT3-984 branch then binds the default
   texture, counts a miss and logs `[gpu] texture not bindable as declared ... rgba32float` once: one
   wrong-looking effect, no error burst, no fallback. Draft: `~/opentes3-work/gfx-diffs-combined/f32filt.diff`
   (scene_logic.hpp/.cpp, wgpu_scene.cpp call site, 5 host-test CHECKs; `git apply --check` ok on
   f13f2f144; not built). Engine rebake to take effect; ride the next WebGPU change.
2. **Downgrade 32f RTTs to rgba16float/r16float when the feature is absent** in `renderTargetFormat`'s
   caller (what OpenMW content wants from rgba32f is almost always range, not precision). Better
   picture than option 1, but changes precision silently; do it only if a 32f target ever ships.
3. **`unfilterable-float` + `textureLoad` in the WGSL permutations.** Not worth it: the GLSL->WGSL path
   would need to know per binding that the bound texture is 32f.
4. **Require the feature in the probe.** No: it would drop the very adapters WebGPU-by-default is for.

Recommendation: option 1 now (cheap, no behaviour change where the feature exists), option 2 the day a
32f target is added; add an `.omwfx` lint (server or Lua test) that refuses `*32f` in shipped shaders.
